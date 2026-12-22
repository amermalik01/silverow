// lib/services/fixed-assets/fa-revaluation.service.ts
//
// Fixed Assets › Revaluation (IAS 16 revaluation model). A revaluation document lists assets
// with a revalued amount; posting it brings each asset's carrying amount to that value:
//
//   Increase  Dr Asset (category Asset Cost account)
//             Cr P&L (reverses earlier revaluation losses of the asset, if any)
//             Cr Revaluation Surplus (equity, "Posted To") — the rest
//   Decrease  Cr Asset
//             Dr Revaluation Surplus — up to the asset's surplus balance
//             Dr P&L (revaluation loss) — the rest
//
// The P&L account is the document's, or else the category's Disposal Loss (decrease) / Disposal
// Gain (reversal) account. Accumulated depreciation is kept; the revaluation is added to the
// asset's gross carrying amount (fa_assets.revaluation_amount). Straight-line depreciation then
// spreads (revalued amount − residual) over the months that were left.

import type { PoolClient } from "pg";

import { faRevaluationSchema, type FaRevaluationInput } from "@/lib/validations/fixed-asset.schema";
import type { FaRevaluation, FaRevaluationLine, FaRevaluationPreviewLine } from "@/types/fixed-asset";

import {
  FixedAssetError,
  addHistory,
  ensureFaSequences,
  monthBounds,
  monthlyDepreciation,
  nextMonthStart,
  nextNumber,
  num,
  query,
  round2,
  withTransaction,
  type FaActor,
} from "./fa-common";
import { postFaJournal, type FaGlLine } from "./fa-gl";

/* ------------------------------------------------------------------ queries */

const HEADER_SELECT = `
  SELECT r.id, r.revaluation_no, r.revaluation_date::text AS revaluation_date, r.method,
         r.surplus_account_id, NULLIF(CONCAT_WS(' – ', sa.code, sa.name), '') AS surplus_account_label,
         r.pl_account_id, NULLIF(CONCAT_WS(' – ', pa.code, pa.name), '') AS pl_account_label,
         r.remarks, r.status, r.asset_count,
         r.total_book_value::float8 AS total_book_value, r.total_revalued_value::float8 AS total_revalued_value,
         r.total_change::float8 AS total_change, r.journal_entry_id, r.journal_entry_no,
         r.created_by_name, r.posted_at, r.created_at
    FROM fa_revaluations r
    LEFT JOIN chart_of_accounts sa ON sa.id = r.surplus_account_id
    LEFT JOIN chart_of_accounts pa ON pa.id = r.pl_account_id`;

/** Asset fields needed to revalue (current values). */
const ASSET_FIELDS = `
  a.id, a.asset_no, a.name, a.status, a.category_id, c.name AS category_name, c.icon AS category_icon,
  a.purchase_date::text AS purchase_date, a.depreciation_method, a.useful_life_years::float8 AS useful_life_years,
  a.reducing_rate::float8 AS reducing_rate, a.residual_value::float8 AS residual_value,
  a.depreciation_start_date::text AS depreciation_start_date,
  (a.purchase_cost + a.revaluation_amount)::float8 AS carrying_cost,
  a.accumulated_depreciation::float8 AS accumulated, a.net_book_value::float8 AS book_value,
  a.revaluation_reserve::float8 AS reserve, a.revaluation_loss::float8 AS pl_loss,
  a.reval_base::float8 AS reval_base, a.reval_months,
  a.last_depreciation_date::text AS last_depreciation_date, a.last_revaluation_date::text AS last_revaluation_date`;

type AssetState = {
  id: string;
  asset_no: string;
  name: string;
  status: string;
  category_id: string;
  category_name: string | null;
  category_icon: string | null;
  purchase_date: string;
  depreciation_method: "STRAIGHT_LINE" | "REDUCING_BALANCE" | "NONE";
  useful_life_years: number;
  reducing_rate: number | null;
  residual_value: number;
  depreciation_start_date: string;
  carrying_cost: number;
  accumulated: number;
  book_value: number;
  reserve: number;
  pl_loss: number;
  reval_base: number | null;
  reval_months: number | null;
  last_depreciation_date: string | null;
  last_revaluation_date: string | null;
};

const normalise = (r: Record<string, unknown>): AssetState => ({
  ...(r as unknown as AssetState),
  useful_life_years: num(r.useful_life_years),
  reducing_rate: r.reducing_rate == null ? null : num(r.reducing_rate),
  residual_value: num(r.residual_value),
  carrying_cost: num(r.carrying_cost),
  accumulated: num(r.accumulated),
  book_value: num(r.book_value),
  reserve: num(r.reserve),
  pl_loss: num(r.pl_loss),
  reval_base: r.reval_base == null ? null : num(r.reval_base),
  reval_months: r.reval_months == null ? null : Number(r.reval_months),
});

async function assetStates(db: PoolClient | null, companyId: string, ids: string[], lock = false): Promise<Map<string, AssetState>> {
  if (!ids.length) return new Map();
  const sql = `SELECT ${ASSET_FIELDS}
                 FROM fa_assets a JOIN fa_categories c ON c.id = a.category_id
                WHERE a.company_id = $1 AND a.id = ANY($2::uuid[]) AND a.deleted_at IS NULL
                ORDER BY a.asset_no
                ${lock ? "FOR UPDATE OF a" : ""}`;
  const rows = db ? (await db.query(sql, [companyId, ids])).rows : await query(sql, [companyId, ids]);
  return new Map(rows.map((r) => [String(r.id), normalise(r)]));
}

/* ------------------------------------------------------------------ maths */

/** IAS 16 split of a revaluation for one asset. */
export function splitRevaluation(bookValue: number, revalued: number, reserve: number, plLoss: number) {
  const change = round2(revalued - bookValue);
  if (change >= 0) {
    const plReversed = round2(Math.min(change, Math.max(0, plLoss)));
    return { change, to_surplus: round2(change - plReversed), from_surplus: 0, to_pl: 0, pl_reversed: plReversed };
  }
  const decrease = -change;
  const fromSurplus = round2(Math.min(decrease, Math.max(0, reserve)));
  return { change, to_surplus: 0, from_surplus: fromSurplus, to_pl: round2(decrease - fromSurplus), pl_reversed: 0 };
}

const monthIndex = (date: string) => {
  const [y, m] = date.split("-").map(Number);
  return y * 12 + (m - 1);
};

/**
 * Straight line: months of depreciation left at the revaluation — at the current monthly
 * charge, or (nothing being charged) what is left of the useful life. Null for other methods.
 */
export function monthsRemaining(a: AssetState, revaluationDate: string): number | null {
  if (a.depreciation_method !== "STRAIGHT_LINE") return null;
  const monthly = monthlyDepreciation({
    method: a.depreciation_method,
    cost: a.carrying_cost,
    residual: a.residual_value,
    usefulLifeYears: a.useful_life_years,
    reducingRate: a.reducing_rate,
    accumulated: a.accumulated,
    rebaseAmount: a.reval_base,
    rebaseMonths: a.reval_months,
  });
  const room = round2(a.book_value - a.residual_value);
  if (monthly > 0 && room > 0) return Math.max(1, Math.ceil(room / monthly - 1e-9));
  const total = Math.max(1, Math.round(a.useful_life_years * 12));
  const nextPeriod = a.last_depreciation_date ? nextMonthStart(a.last_depreciation_date) : monthBounds(a.depreciation_start_date).start;
  const from = nextPeriod > revaluationDate ? nextPeriod : monthBounds(revaluationDate).start;
  return Math.max(0, total - (monthIndex(from) - monthIndex(monthBounds(a.depreciation_start_date).start)));
}

/** Checks that an asset can be revalued on a date. */
function checkAsset(a: AssetState, date: string) {
  if (a.status === "DISPOSED") throw new FixedAssetError(`${a.asset_no} is disposed and cannot be revalued.`, 409);
  if (date < a.purchase_date) throw new FixedAssetError(`${a.asset_no}: the revaluation date is before the purchase date.`, 422);
  if (a.last_depreciation_date && date < a.last_depreciation_date) {
    throw new FixedAssetError(`${a.asset_no}: depreciation is posted up to ${a.last_depreciation_date}; the revaluation date must be on or after it.`, 422);
  }
  if (a.last_revaluation_date && date < a.last_revaluation_date) {
    throw new FixedAssetError(`${a.asset_no} was revalued on ${a.last_revaluation_date}; the revaluation date must be on or after it.`, 422);
  }
}

function parse(raw: unknown): FaRevaluationInput {
  const r = faRevaluationSchema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    const err = new FixedAssetError(issue?.message ?? "Invalid revaluation.", 422);
    (err as FixedAssetError & { field?: string }).field = issue?.path.map(String).join(".");
    throw err;
  }
  return r.data;
}

async function checkAccounts(c: PoolClient, companyId: string, d: FaRevaluationInput) {
  const ids = [d.surplus_account_id, d.pl_account_id].filter(Boolean) as string[];
  const { rows } = await c.query(`SELECT id::text AS id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [companyId, ids]);
  const found = new Set(rows.map((r) => r.id));
  if (!found.has(d.surplus_account_id)) throw new FixedAssetError("The Revaluation Surplus account (Posted To) was not found.", 422);
  if (d.pl_account_id && !found.has(d.pl_account_id)) throw new FixedAssetError("The profit & loss account was not found.", 422);
}

/* ------------------------------------------------------------------ read */

async function getOne(c: PoolClient | null, companyId: string, id: string): Promise<FaRevaluation> {
  const headSql = `${HEADER_SELECT} WHERE r.company_id = $1 AND r.id = $2`;
  const head = c ? (await c.query(headSql, [companyId, id])).rows : await query(headSql, [companyId, id]);
  if (!head.length) throw new FixedAssetError("Revaluation not found.", 404);
  const h = head[0];
  const linesSql = `
    SELECT l.id, l.asset_id, a.asset_no, a.name AS asset_name, c.name AS category_name, c.icon AS category_icon,
           a.status AS asset_status, a.last_depreciation_date::text AS last_depreciation_date,
           CASE WHEN r.status = 'POSTED' THEN l.book_value ELSE a.net_book_value END::float8 AS book_value,
           l.revalued_value::float8 AS revalued_value,
           l.to_surplus::float8 AS to_surplus, l.from_surplus::float8 AS from_surplus,
           l.to_pl::float8 AS to_pl, l.pl_reversed::float8 AS pl_reversed, l.months_remaining
      FROM fa_revaluation_lines l
      JOIN fa_revaluations r ON r.id = l.revaluation_id
      JOIN fa_assets a ON a.id = l.asset_id
      JOIN fa_categories c ON c.id = a.category_id
     WHERE l.revaluation_id = $1
     ORDER BY l.line_no, a.asset_no`;
  const lines = c ? (await c.query(linesSql, [id])).rows : await query(linesSql, [id]);
  return {
    ...(h as unknown as FaRevaluation),
    total_book_value: num(h.total_book_value),
    total_revalued_value: num(h.total_revalued_value),
    total_change: num(h.total_change),
    lines: lines.map((l) => {
      const book = num(l.book_value);
      const revalued = num(l.revalued_value);
      const change = round2(revalued - book);
      return {
        ...(l as unknown as FaRevaluationLine),
        book_value: book,
        revalued_value: revalued,
        change_amount: change,
        change_percent: book ? round2((change / book) * 100) : 0,
        to_surplus: num(l.to_surplus),
        from_surplus: num(l.from_surplus),
        to_pl: num(l.to_pl),
        pl_reversed: num(l.pl_reversed),
        months_remaining: l.months_remaining == null ? null : Number(l.months_remaining),
      };
    }),
  };
}

/* ------------------------------------------------------------------ write */

/** Writes a draft's header and lines (book values as of now). */
async function writeDraft(c: PoolClient, actor: FaActor, id: string | null, d: FaRevaluationInput): Promise<string> {
  await checkAccounts(c, actor.companyId, d);
  const states = await assetStates(c, actor.companyId, d.lines.map((l) => l.asset_id));
  for (const l of d.lines) {
    const a = states.get(l.asset_id);
    if (!a) throw new FixedAssetError("An asset on the revaluation was not found.", 404);
    checkAsset(a, d.revaluation_date);
  }
  const totalBook = round2(d.lines.reduce((s, l) => s + (states.get(l.asset_id)?.book_value ?? 0), 0));
  const totalRevalued = round2(d.lines.reduce((s, l) => s + l.revalued_value, 0));

  let revId = id;
  if (!revId) {
    await ensureFaSequences(actor.companyId);
    const no = await nextNumber(c, actor.companyId, "revaluation");
    const ins = await c.query(
      `INSERT INTO fa_revaluations (company_id, revaluation_no, revaluation_date, method, surplus_account_id, pl_account_id, remarks,
                                    asset_count, total_book_value, total_revalued_value, total_change, created_by, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [
        actor.companyId, no, d.revaluation_date, d.method, d.surplus_account_id, d.pl_account_id, d.remarks,
        d.lines.length, totalBook, totalRevalued, round2(totalRevalued - totalBook), actor.userId, actor.userName,
      ],
    );
    revId = String(ins.rows[0].id);
  } else {
    await c.query(
      `UPDATE fa_revaluations SET revaluation_date = $2, method = $3, surplus_account_id = $4, pl_account_id = $5, remarks = $6,
              asset_count = $7, total_book_value = $8, total_revalued_value = $9, total_change = $10, updated_at = now()
        WHERE id = $1`,
      [revId, d.revaluation_date, d.method, d.surplus_account_id, d.pl_account_id, d.remarks, d.lines.length, totalBook, totalRevalued, round2(totalRevalued - totalBook)],
    );
    await c.query(`DELETE FROM fa_revaluation_lines WHERE revaluation_id = $1`, [revId]);
  }

  for (const [i, l] of d.lines.entries()) {
    const a = states.get(l.asset_id)!;
    await c.query(
      `INSERT INTO fa_revaluation_lines (company_id, revaluation_id, asset_id, line_no, book_value, revalued_value, change_amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [actor.companyId, revId, l.asset_id, i + 1, a.book_value, l.revalued_value, round2(l.revalued_value - a.book_value)],
    );
  }
  return revId;
}

/** Posts a draft (inside the caller's transaction). */
async function post(c: PoolClient, actor: FaActor, id: string): Promise<void> {
  const { rows } = await c.query(
    `SELECT *, revaluation_date::text AS date_text FROM fa_revaluations WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [actor.companyId, id],
  );
  const r = rows[0];
  if (!r) throw new FixedAssetError("Revaluation not found.", 404);
  if (r.status !== "DRAFT") throw new FixedAssetError("This revaluation is already posted.", 409);
  if (!r.surplus_account_id) throw new FixedAssetError("Choose the Revaluation Surplus account (Posted To).", 422);
  const date = String(r.date_text);

  const lineRows = (await c.query(`SELECT id, asset_id, revalued_value::float8 AS revalued_value FROM fa_revaluation_lines WHERE revaluation_id = $1 ORDER BY line_no`, [id])).rows;
  if (!lineRows.length) throw new FixedAssetError("Add at least one asset to the revaluation.", 422);

  const states = await assetStates(c, actor.companyId, lineRows.map((l) => String(l.asset_id)), true);
  const categoryIds = [...new Set([...states.values()].map((a) => a.category_id))];
  const cats = new Map(
    (
      await c.query(
        `SELECT id::text AS id, name, asset_account_id, disposal_gain_account_id, disposal_loss_account_id
           FROM fa_categories WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        [actor.companyId, categoryIds],
      )
    ).rows.map((x) => [x.id, x]),
  );

  const gl: FaGlLine[] = [];
  let totalBook = 0;
  let totalRevalued = 0;
  let changed = 0;

  for (const l of lineRows) {
    const a = states.get(String(l.asset_id));
    if (!a) throw new FixedAssetError("An asset on the revaluation was not found.", 404);
    checkAsset(a, date);
    const revalued = round2(num(l.revalued_value));
    const split = splitRevaluation(a.book_value, revalued, a.reserve, a.pl_loss);
    const months = monthsRemaining(a, date);
    totalBook = round2(totalBook + a.book_value);
    totalRevalued = round2(totalRevalued + revalued);

    if (split.change !== 0) {
      changed += 1;
      const cat = cats.get(a.category_id);
      const label = `${r.revaluation_no} – ${a.asset_no} ${a.name}`;
      if (!cat?.asset_account_id) throw new FixedAssetError(`Set the Asset Cost account on category ${cat?.name ?? ""} (Setup › Fixed Assets).`, 422);
      const plAccount = r.pl_account_id || (split.to_pl > 0 ? cat.disposal_loss_account_id : cat.disposal_gain_account_id);
      if ((split.to_pl > 0 || split.pl_reversed > 0) && !plAccount) {
        throw new FixedAssetError(
          `${a.asset_no}: choose the profit & loss account for revaluation ${split.to_pl > 0 ? "losses" : "gains"}, or set the Disposal ${split.to_pl > 0 ? "Loss" : "Gain"} account on category ${cat.name}.`,
          422,
        );
      }
      if (split.change > 0) {
        gl.push({ account_id: String(cat.asset_account_id), debit: split.change, credit: 0, description: `Revaluation ${label}` });
        if (split.to_surplus > 0) gl.push({ account_id: String(r.surplus_account_id), debit: 0, credit: split.to_surplus, description: `Revaluation surplus ${label}` });
        if (split.pl_reversed > 0) gl.push({ account_id: String(plAccount), debit: 0, credit: split.pl_reversed, description: `Revaluation loss reversed ${label}` });
      } else {
        gl.push({ account_id: String(cat.asset_account_id), debit: 0, credit: -split.change, description: `Revaluation ${label}` });
        if (split.from_surplus > 0) gl.push({ account_id: String(r.surplus_account_id), debit: split.from_surplus, credit: 0, description: `Revaluation surplus used ${label}` });
        if (split.to_pl > 0) gl.push({ account_id: String(plAccount), debit: split.to_pl, credit: 0, description: `Revaluation loss ${label}` });
      }
    }

    // Asset: new carrying amount, surplus / P&L balances, straight-line restart
    const fully = a.depreciation_method !== "NONE" && (revalued - a.residual_value <= 0.005 || months === 0);
    await c.query(
      `UPDATE fa_assets SET
         revaluation_amount = revaluation_amount + $2,
         revaluation_reserve = GREATEST(0, revaluation_reserve + $3),
         revaluation_loss = GREATEST(0, revaluation_loss + $4),
         last_revaluation_date = $5,
         reval_base = $6,
         reval_months = $7,
         status = CASE WHEN status IN ('ACTIVE', 'FULLY_DEPRECIATED') THEN $8 ELSE status END,
         updated_by = $9, updated_at = now()
       WHERE id = $1`,
      [
        a.id,
        split.change,
        round2(split.to_surplus - split.from_surplus),
        round2(split.to_pl - split.pl_reversed),
        date,
        a.depreciation_method === "STRAIGHT_LINE" ? revalued : null,
        a.depreciation_method === "STRAIGHT_LINE" ? months : null,
        fully ? "FULLY_DEPRECIATED" : "ACTIVE",
        actor.userId,
      ],
    );
    await c.query(
      `UPDATE fa_revaluation_lines SET book_value = $2, change_amount = $3, cost_at = $4, accumulated_at = $5,
              to_surplus = $6, from_surplus = $7, to_pl = $8, pl_reversed = $9, months_remaining = $10
        WHERE id = $1`,
      [l.id, a.book_value, split.change, a.carrying_cost, a.accumulated, split.to_surplus, split.from_surplus, split.to_pl, split.pl_reversed, months],
    );
    // A drafted depreciation for the asset was worked out on the old value
    await c.query(`DELETE FROM fa_depreciation_entries WHERE asset_id = $1 AND status = 'DRAFT'`, [a.id]);
    await addHistory(c, actor, a.id, {
      type: "REVALUED",
      date,
      referenceType: "REVALUATION",
      referenceId: id,
      description: `Revalued (${r.revaluation_no}) from ${a.book_value.toFixed(2)} to ${revalued.toFixed(2)}: ${split.change >= 0 ? "increase" : "decrease"} of ${Math.abs(split.change).toFixed(2)}`,
      details: { ...split, months_remaining: months },
    });
  }

  if (!changed) throw new FixedAssetError("Every revalued amount equals the book value — there is nothing to post.", 422);

  const journal = await postFaJournal(c, actor, {
    date,
    type: "FA_REVALUATION",
    reference: String(r.revaluation_no),
    sourceId: id,
    description: `Asset revaluation ${r.revaluation_no}${r.remarks ? ` – ${r.remarks}` : ""}`,
    lines: gl,
  });

  await c.query(
    `UPDATE fa_revaluations SET status = 'POSTED', asset_count = $2, total_book_value = $3, total_revalued_value = $4, total_change = $5,
            journal_entry_id = $6, journal_entry_no = $7, posted_by = $8, posted_at = now(), updated_at = now()
      WHERE id = $1`,
    [id, lineRows.length, totalBook, totalRevalued, round2(totalRevalued - totalBook), journal.id, journal.entry_no, actor.userId],
  );
}

/* ------------------------------------------------------------------ service */

export type FaRevaluationAsset = {
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string | null;
  category_icon: string | null;
  asset_status: string;
  book_value: number;
  revaluation_reserve: number;
  last_depreciation_date: string | null;
  last_revaluation_date: string | null;
};

export const FaRevaluationService = {
  async list(companyId: string, opts: { search?: string; status?: string | null; limit?: number } = {}): Promise<FaRevaluation[]> {
    const params: unknown[] = [companyId];
    let where = "r.company_id = $1";
    if (opts.status === "DRAFT" || opts.status === "POSTED") {
      params.push(opts.status);
      where += ` AND r.status = $${params.length}`;
    }
    if (opts.search?.trim()) {
      params.push(`%${opts.search.trim()}%`);
      where += ` AND (r.revaluation_no ILIKE $${params.length} OR r.remarks ILIKE $${params.length}
                 OR EXISTS (SELECT 1 FROM fa_revaluation_lines l JOIN fa_assets a ON a.id = l.asset_id
                             WHERE l.revaluation_id = r.id AND (a.asset_no ILIKE $${params.length} OR a.name ILIKE $${params.length})))`;
    }
    params.push(Math.min(500, Math.max(1, opts.limit ?? 50)));
    const rows = await query(`${HEADER_SELECT} WHERE ${where} ORDER BY r.revaluation_date DESC, r.created_at DESC LIMIT $${params.length}`, params);
    return rows.map((h) => ({
      ...(h as unknown as FaRevaluation),
      total_book_value: num(h.total_book_value),
      total_revalued_value: num(h.total_revalued_value),
      total_change: num(h.total_change),
    }));
  },

  get(companyId: string, id: string): Promise<FaRevaluation> {
    return getOne(null, companyId, id);
  },

  /** Current book values of assets, picked by id or by asset number (Select Assets / Import). */
  async assets(companyId: string, opts: { ids?: string[]; assetNos?: string[] }): Promise<{ data: FaRevaluationAsset[]; notFound: string[] }> {
    const ids = (opts.ids ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const nos = (opts.assetNos ?? []).map((x) => String(x).trim()).filter(Boolean);
    if (!ids.length && !nos.length) return { data: [], notFound: [] };
    const rows = await query(
      `SELECT a.id::text AS asset_id, a.asset_no, a.name AS asset_name, c.name AS category_name, c.icon AS category_icon,
              a.status AS asset_status, a.net_book_value::float8 AS book_value, a.revaluation_reserve::float8 AS revaluation_reserve,
              a.last_depreciation_date::text AS last_depreciation_date, a.last_revaluation_date::text AS last_revaluation_date
         FROM fa_assets a JOIN fa_categories c ON c.id = a.category_id
        WHERE a.company_id = $1 AND a.deleted_at IS NULL AND a.status <> 'DISPOSED'
          AND (a.id = ANY($2::uuid[]) OR lower(a.asset_no) = ANY($3::text[]))
        ORDER BY a.asset_no`,
      [companyId, ids, nos.map((n) => n.toLowerCase())],
    );
    const data = rows.map((r) => ({ ...(r as unknown as FaRevaluationAsset), book_value: num(r.book_value), revaluation_reserve: num(r.revaluation_reserve) }));
    const foundNos = new Set(data.map((d) => d.asset_no.toLowerCase()));
    return { data, notFound: nos.filter((n) => !foundNos.has(n.toLowerCase())) };
  },

  /** What posting would do for each line, at today's book values. */
  async preview(companyId: string, raw: unknown): Promise<FaRevaluationPreviewLine[]> {
    const b = (raw && typeof raw === "object" ? raw : {}) as { revaluation_date?: string; lines?: { asset_id?: string; revalued_value?: number }[] };
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.revaluation_date ?? "")) ? String(b.revaluation_date) : new Date().toISOString().slice(0, 10);
    const lines = (Array.isArray(b.lines) ? b.lines : []).filter((l) => l?.asset_id && /^[0-9a-f-]{36}$/i.test(String(l.asset_id))).slice(0, 500);
    const states = await assetStates(null, companyId, lines.map((l) => String(l.asset_id)));
    return lines
      .map((l) => {
        const a = states.get(String(l.asset_id));
        if (!a) return null;
        const revalued = round2(Math.max(0, Number(l.revalued_value) || 0));
        const s = splitRevaluation(a.book_value, revalued, a.reserve, a.pl_loss);
        return {
          asset_id: a.id,
          book_value: a.book_value,
          revalued_value: revalued,
          change_amount: s.change,
          to_surplus: s.to_surplus,
          from_surplus: s.from_surplus,
          to_pl: s.to_pl,
          pl_reversed: s.pl_reversed,
          reserve_before: a.reserve,
          months_remaining: monthsRemaining(a, date),
        };
      })
      .filter(Boolean) as FaRevaluationPreviewLine[];
  },

  /** Saves a draft; with `post: true` it is posted straight away. */
  async create(actor: FaActor, raw: unknown): Promise<FaRevaluation> {
    const d = parse(raw);
    return withTransaction(async (c) => {
      const id = await writeDraft(c, actor, null, d);
      if (d.post) await post(c, actor, id);
      return getOne(c, actor.companyId, id);
    });
  },

  async update(actor: FaActor, id: string, raw: unknown): Promise<FaRevaluation> {
    const d = parse(raw);
    return withTransaction(async (c) => {
      const cur = await c.query(`SELECT status FROM fa_revaluations WHERE company_id = $1 AND id = $2 FOR UPDATE`, [actor.companyId, id]);
      if (!cur.rows.length) throw new FixedAssetError("Revaluation not found.", 404);
      if (cur.rows[0].status !== "DRAFT") throw new FixedAssetError("Only a draft revaluation can be changed.", 409);
      await writeDraft(c, actor, id, d);
      if (d.post) await post(c, actor, id);
      return getOne(c, actor.companyId, id);
    });
  },

  async post(actor: FaActor, id: string): Promise<FaRevaluation> {
    return withTransaction(async (c) => {
      await post(c, actor, id);
      return getOne(c, actor.companyId, id);
    });
  },

  /** Deletes a draft. A posted revaluation stays (revalue again to change the value). */
  async remove(actor: FaActor, id: string): Promise<{ ok: true }> {
    return withTransaction(async (c) => {
      const cur = await c.query(`SELECT status FROM fa_revaluations WHERE company_id = $1 AND id = $2 FOR UPDATE`, [actor.companyId, id]);
      if (!cur.rows.length) throw new FixedAssetError("Revaluation not found.", 404);
      if (cur.rows[0].status !== "DRAFT") throw new FixedAssetError("A posted revaluation cannot be deleted. Post a new revaluation to change the value.", 409);
      await c.query(`DELETE FROM fa_revaluations WHERE id = $1`, [id]);
      return { ok: true as const };
    });
  },
};
