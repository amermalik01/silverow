// lib/services/fixed-assets/fa-disposal.service.ts
//
// Asset disposals (sale, scrap, write-off, donation, trade-in).
// Posting: Dr Accumulated Depreciation, Dr Proceeds (if any), Cr Asset Cost,
// and the difference to Disposal Gain (Cr) or Disposal Loss (Dr), from the category accounts.

import type { PoolClient } from "pg";

import { faDisposalSchema, type FaDisposalInput } from "@/lib/validations/fixed-asset.schema";
import type { FaDisposal, FaDisposalPreview } from "@/types/fixed-asset";
import { FixedAssetError, addHistory, nextNumber, num, query, round2, withTransaction, type FaActor } from "./fa-common";
import { postFaJournal, type FaGlLine } from "./fa-gl";

const DISPOSAL_SELECT = `
  SELECT d.id, d.disposal_no, d.disposal_date::text AS disposal_date, d.asset_id, a.asset_no, a.name AS asset_name,
         d.disposal_type, d.disposal_to_party_id, COALESCE(p.name, d.disposal_to_name) AS disposal_to_name,
         d.disposal_value::float8 AS disposal_value, d.proceeds_account_id,
         NULLIF(CONCAT_WS(' – ', ca.code, ca.name), '') AS proceeds_account_label, d.disposal_to_name AS disposal_to_text,
         d.cost_at_disposal::float8 AS cost_at_disposal, d.accumulated_at_disposal::float8 AS accumulated_at_disposal,
         d.book_value_at_disposal::float8 AS book_value_at_disposal, d.gain_loss::float8 AS gain_loss,
         d.status, d.journal_entry_no, d.notes, d.created_at
    FROM fa_disposals d
    JOIN fa_assets a ON a.id = d.asset_id
    LEFT JOIN parties p ON p.id = d.disposal_to_party_id
    LEFT JOIN chart_of_accounts ca ON ca.id = d.proceeds_account_id`;

async function getOne(client: PoolClient, companyId: string, id: string): Promise<FaDisposal> {
  const { rows } = await client.query(`${DISPOSAL_SELECT} WHERE d.company_id = $1 AND d.id = $2`, [companyId, id]);
  if (!rows.length) throw new FixedAssetError("Disposal not found.", 404);
  return rows[0];
}

function parse(raw: unknown): FaDisposalInput {
  const r = faDisposalSchema.safeParse(raw);
  if (!r.success) throw new FixedAssetError(r.error.issues[0]?.message ?? "Invalid disposal.", 422);
  return r.data;
}

async function lockAsset(client: PoolClient, companyId: string, assetId: string) {
  const { rows } = await client.query(
    `SELECT a.id, a.asset_no, a.name, a.status, a.category_id, a.purchase_date::text AS purchase_date,
            (a.purchase_cost + a.revaluation_amount)::float8 AS cost, a.accumulated_depreciation::float8 AS accumulated,
            a.last_depreciation_date::text AS last_depreciation_date
       FROM fa_assets a WHERE a.company_id = $1 AND a.id = $2 AND a.deleted_at IS NULL FOR UPDATE`,
    [companyId, assetId],
  );
  if (!rows.length) throw new FixedAssetError("Asset not found.", 404);
  return rows[0] as {
    id: string;
    asset_no: string;
    name: string;
    status: string;
    category_id: string;
    purchase_date: string;
    cost: number;
    accumulated: number;
    last_depreciation_date: string | null;
  };
}

function previewFor(cost: number, accumulated: number, value: number): FaDisposalPreview {
  const book = round2(cost - accumulated);
  return { cost: round2(cost), accumulated: round2(accumulated), book_value: book, disposal_value: round2(value), gain_loss: round2(value - book) };
}

async function checkProceeds(client: PoolClient, companyId: string, d: FaDisposalInput) {
  if (d.disposal_to_party_id) {
    const p = await client.query(`SELECT 1 FROM parties WHERE company_id = $1 AND id = $2`, [companyId, d.disposal_to_party_id]);
    if (!p.rows.length) throw new FixedAssetError("The party the asset is disposed to was not found.", 422);
  }
  if (d.proceeds_account_id) {
    const a = await client.query(`SELECT 1 FROM chart_of_accounts WHERE company_id = $1 AND id = $2`, [companyId, d.proceeds_account_id]);
    if (!a.rows.length) throw new FixedAssetError("Proceeds account not found.", 422);
  }
}

/** Posts a saved draft disposal (inside the caller's transaction). */
async function post(client: PoolClient, actor: FaActor, id: string): Promise<void> {
  const { rows } = await client.query(`SELECT *, disposal_date::text AS disposal_date_text FROM fa_disposals WHERE company_id = $1 AND id = $2 FOR UPDATE`, [actor.companyId, id]);
  const d = rows[0];
  if (!d) throw new FixedAssetError("Disposal not found.", 404);
  if (d.status !== "DRAFT") throw new FixedAssetError(`This disposal is ${String(d.status).toLowerCase()}.`, 409);

  const asset = await lockAsset(client, actor.companyId, d.asset_id);
  if (asset.status === "DISPOSED") throw new FixedAssetError(`${asset.asset_no} is already disposed.`, 409);
  const date = String(d.disposal_date_text);
  if (asset.last_depreciation_date && asset.last_depreciation_date > date) {
    throw new FixedAssetError(`Depreciation is posted up to ${asset.last_depreciation_date}; the disposal date must be on or after it.`, 422);
  }
  const value = num(d.disposal_value);
  const pv = previewFor(asset.cost, asset.accumulated, value);

  const cat = await client.query(
    `SELECT name, asset_account_id, accum_depr_account_id, disposal_gain_account_id, disposal_loss_account_id
       FROM fa_categories WHERE id = $1`,
    [asset.category_id],
  );
  const c = cat.rows[0];
  const missing: string[] = [];
  if (!c?.asset_account_id) missing.push("Asset Cost");
  if (pv.accumulated > 0 && !c?.accum_depr_account_id) missing.push("Accumulated Depreciation");
  if (pv.gain_loss > 0 && !c?.disposal_gain_account_id) missing.push("Disposal Gain");
  if (pv.gain_loss < 0 && !c?.disposal_loss_account_id) missing.push("Disposal Loss");
  if (missing.length) throw new FixedAssetError(`Set the ${missing.join(", ")} account(s) on category ${c?.name ?? ""} (Setup › Fixed Assets).`, 422);
  if (value > 0 && !d.proceeds_account_id) throw new FixedAssetError("Select the account that receives the disposal proceeds.", 422);

  const desc = `Disposal ${d.disposal_no} – ${asset.asset_no} ${asset.name}`;
  const lines: FaGlLine[] = [
    { account_id: c.accum_depr_account_id, debit: pv.accumulated, credit: 0, description: desc },
    { account_id: d.proceeds_account_id, debit: value, credit: 0, description: desc },
    { account_id: c.asset_account_id, debit: 0, credit: pv.cost, description: desc },
    pv.gain_loss > 0
      ? { account_id: c.disposal_gain_account_id, debit: 0, credit: pv.gain_loss, description: `${desc} (gain)` }
      : { account_id: c.disposal_loss_account_id, debit: -pv.gain_loss, credit: 0, description: `${desc} (loss)` },
  ].filter((l) => l.account_id && (l.debit > 0 || l.credit > 0));

  const journal = await postFaJournal(client, actor, {
    date,
    type: "FA_DISPOSAL",
    reference: d.disposal_no,
    sourceId: id,
    description: desc,
    lines,
  });

  await client.query(
    `UPDATE fa_disposals SET status = 'POSTED', cost_at_disposal = $2, accumulated_at_disposal = $3, book_value_at_disposal = $4,
            gain_loss = $5, journal_entry_id = $6, journal_entry_no = $7, posted_by = $8, posted_at = now(), updated_at = now()
      WHERE id = $1`,
    [id, pv.cost, pv.accumulated, pv.book_value, pv.gain_loss, journal.id, journal.entry_no, actor.userId],
  );
  await client.query(
    `UPDATE fa_assets SET status = 'DISPOSED', is_active = false, disposed_on = $2, disposal_id = $3, updated_by = $4, updated_at = now() WHERE id = $1`,
    [asset.id, date, id, actor.userId],
  );
  // Drafted depreciation for the asset no longer applies
  await client.query(`DELETE FROM fa_depreciation_entries WHERE asset_id = $1 AND status = 'DRAFT'`, [asset.id]);
  await addHistory(client, actor, asset.id, {
    type: "DISPOSED",
    date,
    referenceType: "DISPOSAL",
    referenceId: id,
    description: `Disposed (${d.disposal_no}) for ${value.toFixed(2)}: ${pv.gain_loss >= 0 ? "gain" : "loss"} of ${Math.abs(pv.gain_loss).toFixed(2)}`,
  });
}

export const FaDisposalService = {
  async list(companyId: string, opts: { assetId?: string | null; search?: string; limit?: number } = {}): Promise<FaDisposal[]> {
    const params: unknown[] = [companyId];
    let where = "d.company_id = $1";
    if (opts.assetId) {
      params.push(opts.assetId);
      where += ` AND d.asset_id = $${params.length}`;
    }
    if (opts.search?.trim()) {
      params.push(`%${opts.search.trim()}%`);
      where += ` AND (d.disposal_no ILIKE $${params.length} OR a.asset_no ILIKE $${params.length} OR a.name ILIKE $${params.length})`;
    }
    params.push(Math.min(500, Math.max(1, opts.limit ?? 50)));
    return query<FaDisposal>(`${DISPOSAL_SELECT} WHERE ${where} ORDER BY d.disposal_date DESC, d.created_at DESC LIMIT $${params.length}`, params);
  },

  async get(companyId: string, id: string): Promise<FaDisposal> {
    return withTransaction((c) => getOne(c, companyId, id));
  },

  /** Gain / loss for an asset at a disposal value (book value as currently depreciated). */
  async preview(companyId: string, assetId: string, value: number): Promise<FaDisposalPreview> {
    const rows = await query(
      `SELECT (purchase_cost + revaluation_amount)::float8 AS cost, accumulated_depreciation::float8 AS accumulated
         FROM fa_assets WHERE company_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [companyId, assetId],
    );
    if (!rows.length) throw new FixedAssetError("Asset not found.", 404);
    return previewFor(num(rows[0].cost), num(rows[0].accumulated), Math.max(0, Number(value) || 0));
  },

  /** Saves a draft; with `post: true` it is posted straight away. */
  async create(actor: FaActor, raw: unknown): Promise<FaDisposal> {
    const d = parse(raw);
    return withTransaction(async (c) => {
      const asset = await lockAsset(c, actor.companyId, d.asset_id);
      if (asset.status === "DISPOSED") throw new FixedAssetError(`${asset.asset_no} is already disposed.`, 409);
      if (d.disposal_date < asset.purchase_date) throw new FixedAssetError("The disposal date is before the purchase date.", 422);
      const open = await c.query(`SELECT disposal_no FROM fa_disposals WHERE asset_id = $1 AND status = 'DRAFT'`, [d.asset_id]);
      if (open.rows.length) throw new FixedAssetError(`${asset.asset_no} already has a draft disposal (${open.rows[0].disposal_no}).`, 409);
      await checkProceeds(c, actor.companyId, d);

      const pv = previewFor(asset.cost, asset.accumulated, d.disposal_value);
      const no = await nextNumber(c, actor.companyId, "disposal");
      const ins = await c.query(
        `INSERT INTO fa_disposals (
           company_id, disposal_no, disposal_date, asset_id, disposal_type, disposal_to_party_id, disposal_to_name, disposal_value,
           proceeds_account_id, cost_at_disposal, accumulated_at_disposal, book_value_at_disposal, gain_loss, status, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'DRAFT',$14,$15) RETURNING id`,
        [
          actor.companyId,
          no,
          d.disposal_date,
          d.asset_id,
          d.disposal_type,
          d.disposal_to_party_id,
          d.disposal_to_name,
          d.disposal_value,
          d.proceeds_account_id,
          pv.cost,
          pv.accumulated,
          pv.book_value,
          pv.gain_loss,
          d.notes,
          actor.userId,
        ],
      );
      const id = ins.rows[0].id as string;
      if (d.post) await post(c, actor, id);
      return getOne(c, actor.companyId, id);
    });
  },

  async update(actor: FaActor, id: string, raw: unknown): Promise<FaDisposal> {
    const d = parse(raw);
    return withTransaction(async (c) => {
      const cur = await getOne(c, actor.companyId, id);
      if (cur.status !== "DRAFT") throw new FixedAssetError("Only a draft disposal can be changed.", 409);
      if (cur.asset_id !== d.asset_id) throw new FixedAssetError("The asset of a disposal cannot be changed. Cancel it and create a new one.", 422);
      const asset = await lockAsset(c, actor.companyId, d.asset_id);
      await checkProceeds(c, actor.companyId, d);
      const pv = previewFor(asset.cost, asset.accumulated, d.disposal_value);
      await c.query(
        `UPDATE fa_disposals SET disposal_date = $2, disposal_type = $3, disposal_to_party_id = $4, disposal_to_name = $5,
                disposal_value = $6, proceeds_account_id = $7, cost_at_disposal = $8, accumulated_at_disposal = $9,
                book_value_at_disposal = $10, gain_loss = $11, notes = $12, updated_at = now()
          WHERE id = $1`,
        [id, d.disposal_date, d.disposal_type, d.disposal_to_party_id, d.disposal_to_name, d.disposal_value, d.proceeds_account_id, pv.cost, pv.accumulated, pv.book_value, pv.gain_loss, d.notes],
      );
      if (d.post) await post(c, actor, id);
      return getOne(c, actor.companyId, id);
    });
  },

  async post(actor: FaActor, id: string): Promise<FaDisposal> {
    return withTransaction(async (c) => {
      await post(c, actor, id);
      return getOne(c, actor.companyId, id);
    });
  },

  /** Cancels a draft. A posted disposal is reversed in the G/L, not cancelled here. */
  async cancel(actor: FaActor, id: string): Promise<FaDisposal> {
    return withTransaction(async (c) => {
      const cur = await getOne(c, actor.companyId, id);
      if (cur.status !== "DRAFT") throw new FixedAssetError("Only a draft disposal can be cancelled.", 409);
      await c.query(`UPDATE fa_disposals SET status = 'CANCELLED', updated_at = now() WHERE id = $1`, [id]);
      return getOne(c, actor.companyId, id);
    });
  },
};
