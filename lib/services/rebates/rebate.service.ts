// lib/services/rebate.service.ts

import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { rebateSchema } from "@/lib/validations/rebate.schema";
import type { RebateDraft, RebateType } from "@/types/rebate";

export class RebateError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export type RebateInput = RebateDraft;

const headerFields = [
  "name",
  "rebate_type",
  "scope",
  "calculation_method",
  "price_type",
  "rebate_value",
  "rebate_base",
  "settlement_method",
  "currency_id",
  "start_date",
  "end_date",
  "priority",
  "is_stackable",
  "notes",
] as const;

const headerColumns = headerFields.join(", ");

const selectDetails = `SELECT ra.*, COALESCE((SELECT json_agg(json_build_object('id',rc.id,'category_id',rc.category_id)) FROM rebate_categories rc WHERE rc.rebate_id=ra.id),'[]'::json) AS categories, COALESCE((SELECT json_agg(json_build_object('id',ri.id,'item_id',ri.item_id,'uom_id',ri.uom_id)) FROM rebate_items ri WHERE ri.rebate_id=ra.id),'[]'::json) AS items, COALESCE((SELECT json_agg(json_build_object('id',rt.id,'min_quantity',rt.min_quantity,'max_quantity',rt.max_quantity,'rebate_value',rt.rebate_value) ORDER BY rt.min_quantity) FROM rebate_tiers rt WHERE rt.rebate_id=ra.id),'[]'::json) AS tiers FROM rebate_agreements ra`;

async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

async function verifyParty(
  client: PoolClient,
  companyId: string,
  partyId: string,
  type: RebateType,
) {
  const p = await client.query(
    "SELECT id, is_customer, is_supplier FROM parties WHERE id=$1 AND company_id=$2",
    [partyId, companyId],
  );
  if (p.rowCount !== 1)
    throw new RebateError("Party not found or not uniquely identifiable", 404);
  if (type === "SALES" ? !p.rows[0].is_customer : !p.rows[0].is_supplier)
    throw new RebateError(
      "Party does not have the required customer/supplier role",
      422,
    );
}

function parse(input: unknown): RebateDraft {
  const result = rebateSchema.safeParse(input);
  if (!result.success)
    throw new RebateError(
      result.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; "),
      422,
    );
  return result.data as RebateDraft;
}

async function getOne(
  client: PoolClient,
  companyId: string,
  id: string,
  lock = false,
): Promise<RebateDraft> {
  const result = await client.query(
    `${selectDetails} WHERE ra.company_id=$1 AND ra.id=$2 AND ra.deleted_at IS NULL ${lock ? "FOR UPDATE OF ra" : ""}`,
    [companyId, id],
  );
  if (!result.rows.length) throw new RebateError("Rebate not found", 404);
  return result.rows[0] as RebateDraft;
}

async function audit(
  client: PoolClient,
  companyId: string,
  id: string,
  action: string,
  oldData: unknown,
  newData: unknown,
  userId: string | null,
) {
  await client.query(
    "INSERT INTO rebate_history(company_id,rebate_id,action,old_data,new_data,changed_by) VALUES ($1,$2,$3,$4,$5,$6)",
    [
      companyId,
      id,
      action,
      oldData ? JSON.stringify(oldData) : null,
      newData ? JSON.stringify(newData) : null,
      userId,
    ],
  );
}

async function syncChildren(
  client: PoolClient,
  companyId: string,
  id: string,
  data: RebateDraft,
) {
  // Safe only for DRAFT agreements; activated agreements are immutable.
  await client.query(
    "DELETE FROM rebate_categories WHERE company_id=$1 AND rebate_id=$2",
    [companyId, id],
  );
  await client.query(
    "DELETE FROM rebate_items WHERE company_id=$1 AND rebate_id=$2",
    [companyId, id],
  );
  await client.query(
    "DELETE FROM rebate_tiers WHERE company_id=$1 AND rebate_id=$2",
    [companyId, id],
  );
  for (const c of data.categories)
    await client.query(
      "INSERT INTO rebate_categories(company_id,rebate_id,category_id) VALUES($1,$2,$3)",
      [companyId, id, c.category_id],
    );
  for (const i of data.items) {
    const owned = await client.query(
      "SELECT id FROM items WHERE id=$1 AND company_id=$2",
      [i.item_id, companyId],
    );
    if (!owned.rowCount)
      throw new RebateError("Selected item is not in this company", 422);
    await client.query(
      "INSERT INTO rebate_items(company_id,rebate_id,item_id,uom_id) VALUES($1,$2,$3,$4)",
      [companyId, id, i.item_id, i.uom_id ?? null],
    );
  }
  for (const t of data.tiers)
    await client.query(
      "INSERT INTO rebate_tiers(company_id,rebate_id,min_quantity,max_quantity,rebate_value) VALUES($1,$2,$3,$4,$5)",
      [companyId, id, t.min_quantity, t.max_quantity, t.rebate_value],
    );
}

function validateTiers(data: RebateDraft) {
  if (data.calculation_method === "FLAT" && data.tiers.length)
    throw new RebateError("Flat rebates cannot contain tiers", 422);
  const tiers = [...data.tiers].sort((a, b) => a.min_quantity - b.min_quantity);
  for (let i = 0; i < tiers.length; i++) {
    if (data.price_type === "PERCENTAGE" && tiers[i].rebate_value > 100)
      throw new RebateError("Tier percentage exceeds 100", 422);
    if (
      i > 0 &&
      (tiers[i - 1].max_quantity === null ||
        tiers[i - 1].max_quantity! >= tiers[i].min_quantity)
    )
      throw new RebateError("Rebate tiers overlap", 422);
  }
  if (
    data.scope === "UNIVERSAL" &&
    (data.items.length || data.categories.length)
  )
    throw new RebateError(
      "Universal rebates cannot have scope selections",
      422,
    );
  if (data.scope === "CATEGORY" && data.items.length)
    throw new RebateError("Category rebates cannot have item selections", 422);
  if (data.scope === "ITEM" && data.categories.length)
    throw new RebateError("Item rebates cannot have category selections", 422);
}

/**
 * Activation is blocked when another active (or expired) agreement of the same kind
 * overlaps its dates for the same party and currency: two universal rebates, two item
 * rebates sharing an item, or two category rebates sharing a category. At most one
 * rebate applies to a line, so this keeps the choice clear.
 */
async function checkActiveConflicts(
  client: PoolClient,
  companyId: string,
  rebate: RebateDraft,
) {
  const matches = await client.query(
    `SELECT ra.rebate_no
       FROM rebate_agreements ra
      WHERE ra.company_id = $1 AND ra.party_id = $2 AND ra.rebate_type = $3
        AND ra.status IN ('ACTIVE', 'EXPIRED') AND ra.deleted_at IS NULL AND ra.id <> $4
        AND ra.start_date <= $6::date AND ra.end_date >= $5::date
        AND ra.scope = $7 AND ra.currency_id = $8
        AND (
          $7 = 'UNIVERSAL'
          OR ($7 = 'ITEM' AND EXISTS (
                SELECT 1 FROM rebate_items a JOIN rebate_items b ON b.item_id = a.item_id
                 WHERE a.rebate_id = ra.id AND b.rebate_id = $4
                   AND (a.uom_id IS NULL OR b.uom_id IS NULL OR a.uom_id = b.uom_id)))
          OR ($7 = 'CATEGORY' AND EXISTS (
                SELECT 1 FROM rebate_categories a JOIN rebate_categories b ON b.category_id = a.category_id
                 WHERE a.rebate_id = ra.id AND b.rebate_id = $4))
        )
      LIMIT 1`,
    [
      companyId,
      rebate.party_id,
      rebate.rebate_type,
      rebate.id,
      dateText(rebate.start_date),
      dateText(rebate.end_date),
      rebate.scope,
      rebate.currency_id,
    ],
  );
  if (matches.rowCount) {
    const kind =
      rebate.scope === "UNIVERSAL" ? "universal rebate" : rebate.scope === "ITEM" ? "rebate for the same items" : "rebate for the same categories";
    throw new RebateError(
      `Another active ${kind} (${matches.rows[0].rebate_no}) overlaps these dates. End it first, or change the dates.`,
      409,
    );
  }
}

/** A DATE value as YYYY-MM-DD without shifting it across time zones. */
function dateText(value: unknown): string {
  if (value instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}`;
  }
  return String(value ?? "").slice(0, 10);
}

/** Active agreements past their end date become Expired. */
async function expireDue(client: PoolClient, companyId: string) {
  await client.query(
    `UPDATE rebate_agreements SET status = 'EXPIRED', updated_at = NOW()
      WHERE company_id = $1 AND status = 'ACTIVE' AND end_date < CURRENT_DATE AND deleted_at IS NULL`,
    [companyId],
  );
}

/** Inserts a draft agreement (numbered) with its items, categories and tiers. */
async function insertDraft(
  c: PoolClient,
  companyId: string,
  partyId: string,
  data: RebateDraft,
  userId: string | null,
  action = "CREATED",
) {
  validateTiers(data);
  await verifyParty(c, companyId, partyId, data.rebate_type);
  const seq = await c.query(
    "SELECT get_next_sequence($1::uuid,$2::text) AS code",
    [
      companyId,
      data.rebate_type === "SALES" ? "sales_rebate" : "purchase_rebate",
    ],
  );
  const vals = headerFields.map((k) => data[k] ?? null);
  const r = await c.query(
    `INSERT INTO rebate_agreements(company_id,party_id,rebate_no,${headerColumns},created_by,updated_by) VALUES($1,$2,$3,${headerFields.map((_, i) => `$${i + 4}`).join(",")},$${headerFields.length + 4},$${headerFields.length + 5}) RETURNING id`,
    [companyId, partyId, seq.rows[0].code, ...vals, userId, userId],
  );
  const id = r.rows[0].id as string;
  await syncChildren(c, companyId, id, data);
  const saved = await getOne(c, companyId, id);
  await audit(c, companyId, id, action, null, saved, userId);
  return saved;
}

export const RebateService = {
  list: async (companyId: string, partyId: string, type: RebateType) => {
    const client = await pool.connect();
    try {
      await verifyParty(client, companyId, partyId, type);
      await expireDue(client, companyId);
      const r = await client.query(
        `${selectDetails} WHERE ra.company_id=$1 AND ra.party_id=$2 AND ra.rebate_type=$3 AND ra.deleted_at IS NULL ORDER BY ra.created_at DESC`,
        [companyId, partyId, type],
      );
      return r.rows as RebateDraft[];
    } finally {
      client.release();
    }
  },
  get: async (companyId: string, id: string) => {
    const c = await pool.connect();
    try {
      await expireDue(c, companyId);
      return await getOne(c, companyId, id);
    } finally {
      c.release();
    }
  },
  create: async (
    companyId: string,
    partyId: string,
    raw: unknown,
    userId: string | null,
  ) =>
    withTransaction(async (c) => {
      const data = parse(raw);
      if (data.party_id !== partyId)
        throw new RebateError("Party mismatch", 422);
      return insertDraft(c, companyId, partyId, data, userId);
    }),
  update: async (
    companyId: string,
    id: string,
    raw: unknown,
    userId: string | null,
  ) =>
    withTransaction(async (c) => {
      const old = await getOne(c, companyId, id, true);
      if (old.status !== "DRAFT")
        throw new RebateError("Only draft agreements may be edited", 409);
      const data = parse(raw);
      validateTiers(data);
      if (
        data.party_id !== old.party_id ||
        data.rebate_type !== old.rebate_type
      )
        throw new RebateError("Cannot change party or rebate side", 422);
      await verifyParty(c, companyId, data.party_id, data.rebate_type);
      const sets = headerFields.map((k, i) => `${k}=$${i + 3}`).join(",");
      await c.query(
        `UPDATE rebate_agreements SET ${sets},updated_by=$${headerFields.length + 3},updated_at=NOW() WHERE company_id=$1 AND id=$2`,
        [companyId, id, ...headerFields.map((k) => data[k] ?? null), userId],
      );
      await syncChildren(c, companyId, id, data);
      const saved = await getOne(c, companyId, id);
      await audit(c, companyId, id, "UPDATED", old, saved, userId);
      return saved;
    }),
  transition: async (
    companyId: string,
    id: string,
    action: "ACTIVATED" | "CANCELLED",
    userId: string | null,
  ) =>
    withTransaction(async (c) => {
      // Serialize activations per company/party and prevent concurrent conflicting activations.
      await expireDue(c, companyId);
      const old = await getOne(c, companyId, id, true);
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
        companyId,
        old.party_id,
      ]);
      if (action === "ACTIVATED") {
        if (old.status !== "DRAFT")
          throw new RebateError("Only drafts can be activated", 409);
        validateTiers(old);
        await verifyParty(c, companyId, old.party_id, old.rebate_type);
        await checkActiveConflicts(c, companyId, old);
      } else if (!["DRAFT", "ACTIVE", "SUSPENDED"].includes(old.status ?? ""))
        throw new RebateError("Agreement cannot be cancelled", 409);
      const status = action === "ACTIVATED" ? "ACTIVE" : "CANCELLED";
      await c.query(
        "UPDATE rebate_agreements SET status=$3,updated_by=$4,updated_at=NOW() WHERE company_id=$1 AND id=$2",
        [companyId, id, status, userId],
      );
      const saved = await getOne(c, companyId, id);
      await audit(c, companyId, id, action, old, saved, userId);
      return saved;
    }),
  /**
   * An active agreement can't be edited: this ends it today (or cancels it if it
   * hasn't started) and copies it into a new draft that starts tomorrow.
   */
  endAndCopy: async (companyId: string, id: string, userId: string | null) =>
    withTransaction(async (c) => {
      await expireDue(c, companyId);
      const old = await getOne(c, companyId, id, true);
      if (old.status !== "ACTIVE")
        throw new RebateError("Only active agreements can be ended and copied", 409);
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
        companyId,
        old.party_id,
      ]);
      const d = await c.query(
        `SELECT to_char(start_date,'YYYY-MM-DD') AS s, to_char(end_date,'YYYY-MM-DD') AS e,
                to_char(CURRENT_DATE,'YYYY-MM-DD') AS today, to_char(CURRENT_DATE + 1,'YYYY-MM-DD') AS tomorrow
           FROM rebate_agreements WHERE company_id=$1 AND id=$2`,
        [companyId, id],
      );
      const { s, e, today, tomorrow } = d.rows[0] as Record<string, string>;
      const started = s <= today;

      if (started) {
        await c.query(
          "UPDATE rebate_agreements SET end_date=LEAST(end_date, CURRENT_DATE),updated_by=$3,updated_at=NOW() WHERE company_id=$1 AND id=$2",
          [companyId, id, userId],
        );
      } else {
        await c.query(
          "UPDATE rebate_agreements SET status='CANCELLED',updated_by=$3,updated_at=NOW() WHERE company_id=$1 AND id=$2",
          [companyId, id, userId],
        );
      }
      const ended = await getOne(c, companyId, id);
      await audit(c, companyId, id, started ? "ENDED" : "CANCELLED", old, ended, userId);

      const copy = parse({
        party_id: old.party_id,
        name: old.name,
        rebate_type: old.rebate_type,
        scope: old.scope,
        calculation_method: old.calculation_method,
        price_type: old.price_type,
        rebate_value: old.rebate_value,
        rebate_base: old.rebate_base,
        settlement_method: old.settlement_method,
        currency_id: old.currency_id,
        start_date: started ? tomorrow : s,
        end_date: e > (started ? tomorrow : s) ? e : started ? tomorrow : s,
        priority: old.priority,
        is_stackable: false,
        notes: old.notes ?? "",
        categories: (old.categories || []).map((x) => ({ category_id: x.category_id })),
        items: (old.items || []).map((x) => ({ item_id: x.item_id, uom_id: x.uom_id ?? null })),
        tiers: (old.tiers || []).map((t) => ({
          min_quantity: Number(t.min_quantity),
          max_quantity: t.max_quantity === null || t.max_quantity === undefined ? null : Number(t.max_quantity),
          rebate_value: Number(t.rebate_value),
        })),
      });
      const draft = await insertDraft(c, companyId, old.party_id, copy, userId, "COPIED");
      return { ended, copy: draft };
    }),
  history: async (companyId: string, id: string) => {
    const c = await pool.connect();
    try {
      await getOne(c, companyId, id);
      const r = await c.query(
        "SELECT * FROM rebate_history WHERE company_id=$1 AND rebate_id=$2 ORDER BY changed_at DESC",
        [companyId, id],
      );
      return r.rows;
    } finally {
      c.release();
    }
  },
  transactions: async (companyId: string, id: string) => {
    const c = await pool.connect();
    try {
      await getOne(c, companyId, id);
      const r = await c.query(
        `SELECT rt.*, to_char(rt.posting_date,'YYYY-MM-DD') AS posting_date, i.item_code, i.name AS item_name
           FROM rebate_transactions rt
           LEFT JOIN items i ON i.id = rt.item_id
          WHERE rt.company_id=$1 AND rt.rebate_id=$2
          ORDER BY rt.posting_date DESC, rt.created_at DESC`,
        [companyId, id],
      );
      return r.rows;
    } finally {
      c.release();
    }
  },
};
