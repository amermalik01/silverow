// lib/services/fixed-assets/fa-depreciation.service.ts
//
// Monthly depreciation: the schedule for a period (which assets are due, posted, scheduled),
// a journal preview, a draft run for the month, and posting it to the G/L
// (Dr Depreciation Expense / Cr Accumulated Depreciation, per category accounts).
// One run per month; a draft is replaced when the month is run again.

import type { PoolClient } from "pg";

import { faDepreciationRunSchema } from "@/lib/validations/fixed-asset.schema";
import type { FaDepreciationLine, FaDepreciationRun, FaDepreciationSchedule, FaJournalPreviewLine } from "@/types/fixed-asset";
import {
  FixedAssetError,
  addHistory,
  monthBounds,
  monthlyDepreciation,
  periodIndex,
  rbYearJoin,
  nextMonthStart,
  nextNumber,
  num,
  query,
  round2,
  withTransaction,
  type FaActor,
} from "./fa-common";
import { postFaJournal, type FaGlLine } from "./fa-gl";

export type FaScheduleShow = "due" | "due_only" | "posted" | "all";
export const FA_SCHEDULE_SHOW: FaScheduleShow[] = ["due", "due_only", "posted", "all"];

export type FaScheduleFilters = {
  categoryId?: string | null;
  locationId?: string | null;
  method?: string | null;
  search?: string | null;
  /** due: due + posted this period · due_only: not yet depreciated this period · posted · all: every depreciable asset */
  show?: FaScheduleShow;
};

const RUN_SELECT = `
  SELECT id, run_no, period_start::text AS period_start, period_end::text AS period_end, posting_date::text AS posting_date,
         status, asset_count, total_amount::float8 AS total_amount, journal_entry_id, journal_entry_no, notes,
         posted_at, created_at
    FROM fa_depreciation_runs`;

type AssetRow = {
  id: string;
  asset_no: string;
  name: string;
  category_id: string;
  category_name: string | null;
  location_name: string | null;
  status: string;
  depreciation_method: "STRAIGHT_LINE" | "REDUCING_BALANCE" | "NONE";
  purchase_cost: number;
  useful_life_years: number;
  reducing_rate: number | null;
  residual_value: number;
  accumulated_depreciation: number;
  reval_base: number | null;
  reval_months: number | null;
  depreciation_start_date: string;
  last_depreciation_date: string | null;
  image_url: string | null;
  posted_amount: number | null;
  posted_accumulated: number | null;
  posted_opening: number | null;
  year_open_nbv: number | null;
  year_open_period: string | null;
};

async function assetsForPeriod(client: PoolClient | null, companyId: string, period: { start: string; end: string }, f: FaScheduleFilters) {
  const params: unknown[] = [companyId, period.start];
  let where = `a.company_id = $1 AND a.deleted_at IS NULL AND a.depreciation_method <> 'NONE'
               AND (a.status IN ('ACTIVE', 'FULLY_DEPRECIATED') OR pe.id IS NOT NULL)`;
  if (f.categoryId) {
    params.push(f.categoryId);
    where += ` AND a.category_id = $${params.length}`;
  }
  if (f.locationId) {
    params.push(f.locationId);
    where += ` AND a.location_id = $${params.length}`;
  }
  if (f.method && f.method !== "ALL") {
    params.push(f.method);
    where += ` AND a.depreciation_method = $${params.length}`;
  }
  if (f.search?.trim()) {
    params.push(`%${f.search.trim()}%`);
    where += ` AND (a.asset_no ILIKE $${params.length} OR a.name ILIKE $${params.length})`;
  }
  const sql = `
    SELECT a.id, a.asset_no, a.name, a.category_id, c.name AS category_name, loc.name AS location_name, a.status,
           a.depreciation_method, (a.purchase_cost + a.revaluation_amount)::float8 AS purchase_cost, a.useful_life_years::float8 AS useful_life_years,
           a.reval_base::float8 AS reval_base, a.reval_months,
           a.reducing_rate::float8 AS reducing_rate, a.residual_value::float8 AS residual_value,
           a.accumulated_depreciation::float8 AS accumulated_depreciation,
           a.depreciation_start_date::text AS depreciation_start_date, a.last_depreciation_date::text AS last_depreciation_date,
           img.file_path AS image_url,
           pe.amount::float8 AS posted_amount, pe.accumulated_after::float8 AS posted_accumulated, pe.opening_nbv::float8 AS posted_opening,
           ry.year_open_nbv, ry.year_open_period
      FROM fa_assets a
      JOIN fa_categories c ON c.id = a.category_id
      LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
      LEFT JOIN fa_depreciation_entries pe
        ON pe.asset_id = a.id AND pe.period_start = $2::date AND pe.status = 'POSTED'
      ${rbYearJoin("$2::date")}
      LEFT JOIN LATERAL (
        SELECT at.file_path FROM attachments at
         WHERE at.company_id = a.company_id AND at.module = 'fixed_asset'
           AND at.record_id::text = a.id::text AND at.mime_type LIKE 'image/%'
         ORDER BY at.created_at DESC LIMIT 1
      ) img ON true
     WHERE ${where}
     ORDER BY a.asset_no`;
  const result = client ? await client.query(sql, params) : { rows: await query(sql, params) };
  return result.rows as unknown as AssetRow[];
}

/** One asset's line for the period. */
function lineFor(a: AssetRow, period: { start: string; end: string }): FaDepreciationLine {
  const base = {
    asset_id: a.id,
    asset_no: a.asset_no,
    name: a.name,
    category_id: a.category_id,
    category_name: a.category_name,
    location_name: a.location_name,
    method: a.depreciation_method,
    purchase_cost: num(a.purchase_cost),
    useful_life_years: num(a.useful_life_years),
    residual_value: num(a.residual_value),
    last_run: a.last_depreciation_date,
    image_url: a.image_url,
  };

  if (a.posted_amount != null) {
    return {
      ...base,
      opening_nbv: num(a.posted_opening),
      amount: num(a.posted_amount),
      accumulated_after: num(a.posted_accumulated),
      closing_nbv: round2(num(a.purchase_cost) - num(a.posted_accumulated)),
      next_run: monthBounds(nextMonthStart(period.start)).end,
      state: "POSTED",
    };
  }

  const amount = monthlyDepreciation({
    method: a.depreciation_method,
    cost: num(a.purchase_cost),
    residual: num(a.residual_value),
    usefulLifeYears: num(a.useful_life_years),
    reducingRate: a.reducing_rate,
    accumulated: num(a.accumulated_depreciation),
    rebaseAmount: a.reval_base == null ? null : num(a.reval_base),
    rebaseMonths: a.reval_months == null ? null : Number(a.reval_months),
    periodIndex: periodIndex(a.depreciation_start_date, period.start),
    yearOpeningNbv: a.year_open_nbv == null ? null : num(a.year_open_nbv),
    yearOpeningIndex: a.year_open_period ? periodIndex(a.depreciation_start_date, a.year_open_period) : null,
  });
  const opening = round2(num(a.purchase_cost) - num(a.accumulated_depreciation));
  const startsLater = a.depreciation_start_date > period.end;
  const alreadyCovered = a.last_depreciation_date != null && a.last_depreciation_date >= period.start;
  const nextStart = a.last_depreciation_date ? nextMonthStart(a.last_depreciation_date) : monthBounds(a.depreciation_start_date).start;
  // Earlier months not run yet: the asset waits until they are (months are never skipped)
  const behind = !alreadyCovered && !startsLater && nextStart < period.start;
  const state: FaDepreciationLine["state"] =
    amount <= 0 ? "COMPLETE" : startsLater ? "SCHEDULED" : alreadyCovered ? "POSTED" : behind ? "BEHIND" : "DUE";

  return {
    ...base,
    opening_nbv: opening,
    amount: state === "DUE" || state === "SCHEDULED" || state === "BEHIND" ? amount : 0,
    accumulated_after: round2(num(a.accumulated_depreciation) + (state === "DUE" ? amount : 0)),
    closing_nbv: round2(opening - (state === "DUE" ? amount : 0)),
    next_run: amount > 0 ? monthBounds(state === "DUE" ? period.start : nextStart).end : null,
    state,
  };
}

/** G/L lines for the due lines: Dr expense / Cr accumulated per category. */
async function journalLines(client: PoolClient | null, companyId: string, lines: FaDepreciationLine[], periodLabel: string) {
  const categoryIds = [...new Set(lines.map((l) => l.category_id))];
  if (!categoryIds.length) return { gl: [] as FaGlLine[], preview: [] as FaJournalPreviewLine[], missing: [] as string[] };
  const sql = `SELECT c.id, c.name, c.depr_expense_account_id, c.accum_depr_account_id,
                      CONCAT_WS(' – ', e.code, e.name) AS expense_label, CONCAT_WS(' – ', ac.code, ac.name) AS accum_label
                 FROM fa_categories c
                 LEFT JOIN chart_of_accounts e ON e.id = c.depr_expense_account_id
                 LEFT JOIN chart_of_accounts ac ON ac.id = c.accum_depr_account_id
                WHERE c.company_id = $1 AND c.id = ANY($2::uuid[])`;
  const rows = client ? (await client.query(sql, [companyId, categoryIds])).rows : await query(sql, [companyId, categoryIds]);
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const missing: string[] = [];
  const gl: FaGlLine[] = [];
  const preview = new Map<string, FaJournalPreviewLine>();

  for (const categoryId of categoryIds) {
    const cat = byId.get(categoryId);
    const total = round2(lines.filter((l) => l.category_id === categoryId).reduce((s, l) => s + l.amount, 0));
    if (!cat || total <= 0) continue;
    if (!cat.depr_expense_account_id || !cat.accum_depr_account_id) {
      missing.push(String(cat.name));
      continue;
    }
    const desc = `Depreciation ${periodLabel} – ${cat.name}`;
    gl.push({ account_id: String(cat.depr_expense_account_id), debit: total, credit: 0, description: desc });
    gl.push({ account_id: String(cat.accum_depr_account_id), debit: 0, credit: total, description: desc });

    for (const [id, label, debit, credit] of [
      [cat.depr_expense_account_id, cat.expense_label, total, 0],
      [cat.accum_depr_account_id, cat.accum_label, 0, total],
    ] as [string, string, number, number][]) {
      const key = `${id}|${debit ? "D" : "C"}`;
      const cur = preview.get(key);
      if (cur) {
        cur.debit = round2(cur.debit + debit);
        cur.credit = round2(cur.credit + credit);
      } else {
        preview.set(key, {
          account_id: id,
          account_label: label,
          description: debit ? "Depreciation Expense" : "Accumulated Depreciation",
          debit,
          credit,
        });
      }
    }
  }
  return { gl, preview: [...preview.values()].sort((a, b) => b.debit - a.debit), missing };
}

const periodLabel = (start: string) =>
  new Date(`${start}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

export const FaDepreciationService = {
  /** Schedule for a month, with totals, the run (if any) and the journal preview. */
  async schedule(companyId: string, periodValue: string, filters: FaScheduleFilters = {}): Promise<FaDepreciationSchedule> {
    const period = monthBounds(periodValue);
    const assets = await assetsForPeriod(null, companyId, period, filters);
    const all = assets.map((a) => lineFor(a, period));
    const show = filters.show ?? "due";
    const lines =
      show === "all"
        ? all
        : all.filter((l) =>
            show === "posted" ? l.state === "POSTED" : show === "due_only" ? l.state === "DUE" || l.state === "BEHIND" : l.state !== "SCHEDULED" && l.state !== "COMPLETE",
          );
    // Totals and the run cover every asset, whichever are shown
    const behindLines = all.filter((l) => l.state === "BEHIND");
    const behindFrom = behindLines.map((l) => l.next_run ?? "").filter(Boolean).sort()[0] ?? null;

    const due = all.filter((l) => l.state === "DUE");
    const { preview, missing } = await journalLines(null, companyId, due, periodLabel(period.start));
    const runs = await query<FaDepreciationRun>(`${RUN_SELECT} WHERE company_id = $1 AND period_start = $2::date ORDER BY created_at`, [
      companyId,
      period.start,
    ]);
    const totals = await query(
      `SELECT COALESCE(SUM(accumulated_depreciation), 0)::float8 AS accumulated, COALESCE(SUM(net_book_value), 0)::float8 AS nbv,
              (SELECT bc.code FROM company_currencies bcc JOIN currencies bc ON bc.id = bcc.currency_id
                WHERE bcc.company_id = $1 AND bcc.is_base = true LIMIT 1) AS currency_code
         FROM fa_assets WHERE company_id = $1 AND deleted_at IS NULL AND status <> 'DISPOSED'`,
      [companyId],
    );

    return {
      period: { ...period, label: periodLabel(period.start) },
      lines,
      summary: {
        dueCount: due.length,
        dueAmount: round2(due.reduce((s, l) => s + l.amount, 0)),
        postedAmount: round2(all.filter((l) => l.state === "POSTED").reduce((s, l) => s + l.amount, 0)),
        postedCount: all.filter((l) => l.state === "POSTED").length,
        behindCount: behindLines.length,
        behindFrom: behindFrom ? behindFrom.slice(0, 7) : null,
        accumulated: num(totals[0]?.accumulated),
        nbv: num(totals[0]?.nbv),
      },
      currencyCode: (totals[0]?.currency_code as string) || "GBP",
      run: runs.find((r) => r.status === "DRAFT") ?? null,
      postedRuns: runs.filter((r) => r.status === "POSTED"),
      journalPreview: preview,
      missingAccounts: missing,
    };
  },

  async listRuns(companyId: string, limit = 24): Promise<FaDepreciationRun[]> {
    return query<FaDepreciationRun>(`${RUN_SELECT} WHERE company_id = $1 ORDER BY period_start DESC, created_at DESC LIMIT $2`, [companyId, limit]);
  },

  async getRun(companyId: string, id: string) {
    const runs = await query<FaDepreciationRun>(`${RUN_SELECT} WHERE company_id = $1 AND id = $2`, [companyId, id]);
    if (!runs.length) throw new FixedAssetError("Depreciation run not found.", 404);
    const entries = await query(
      `SELECT de.asset_id, a.asset_no, a.name, c.name AS category_name, de.opening_nbv::float8 AS opening_nbv,
              de.amount::float8 AS amount, de.accumulated_after::float8 AS accumulated_after, de.closing_nbv::float8 AS closing_nbv, de.status
         FROM fa_depreciation_entries de
         JOIN fa_assets a ON a.id = de.asset_id
         JOIN fa_categories c ON c.id = de.category_id
        WHERE de.run_id = $1 ORDER BY a.asset_no`,
      [id],
    );
    return { run: runs[0], entries };
  },

  /**
   * Draft run for the month (replaces an earlier draft of the same month). Covers the assets
   * due and not yet depreciated for the month, so after a posted run a further run picks up
   * assets added or brought up to date since.
   */
  async createRun(actor: FaActor, raw: unknown): Promise<FaDepreciationRun> {
    const parsed = faDepreciationRunSchema.safeParse(raw);
    if (!parsed.success) throw new FixedAssetError(parsed.error.issues[0]?.message ?? "Invalid run.", 422);
    const d = parsed.data;
    const period = monthBounds(d.period);

    return withTransaction(async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext('fa_depreciation'))`, [actor.companyId]);
      const existing = await c.query(
        `SELECT id, status, run_no FROM fa_depreciation_runs WHERE company_id = $1 AND period_start = $2::date AND status = 'DRAFT'`,
        [actor.companyId, period.start],
      );
      if (existing.rows.length) await c.query(`DELETE FROM fa_depreciation_runs WHERE id = $1`, [existing.rows[0].id]);

      const assets = await assetsForPeriod(c, actor.companyId, period, {});
      const lines = assets.map((a) => lineFor(a, period));
      const due = lines.filter((l) => l.state === "DUE" && l.amount > 0);
      if (!due.length) {
        const posted = lines.some((l) => l.state === "POSTED");
        throw new FixedAssetError(
          posted
            ? `Every asset due in ${periodLabel(period.start)} is already posted.`
            : `No assets are due for depreciation in ${periodLabel(period.start)}.`,
          422,
        );
      }

      const runNo = existing.rows[0]?.run_no ?? (await nextNumber(c, actor.companyId, "depreciation"));
      const total = round2(due.reduce((s, l) => s + l.amount, 0));
      const { rows } = await c.query(
        `INSERT INTO fa_depreciation_runs (company_id, run_no, period_start, period_end, posting_date, status, asset_count, total_amount, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, 'DRAFT', $6, $7, $8, $9) RETURNING id`,
        [actor.companyId, runNo, period.start, period.end, d.posting_date || period.end, due.length, total, d.notes, actor.userId],
      );
      const runId = rows[0].id as string;
      for (const l of due) {
        await c.query(
          `INSERT INTO fa_depreciation_entries
             (company_id, run_id, asset_id, category_id, period_start, period_end, opening_nbv, amount, accumulated_after, closing_nbv, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'DRAFT')`,
          [actor.companyId, runId, l.asset_id, l.category_id, period.start, period.end, l.opening_nbv, l.amount, l.accumulated_after, l.closing_nbv],
        );
      }
      const run = await c.query(`${RUN_SELECT} WHERE id = $1`, [runId]);
      return run.rows[0];
    });
  },

  /** Posts a draft run: amounts are recalculated from the assets as they are now, then posted to the G/L. */
  async postRun(actor: FaActor, runId: string): Promise<FaDepreciationRun> {
    return withTransaction(async (c) => {
      const r = await c.query(`SELECT *, period_start::text AS period_start_text, posting_date::text AS posting_date_text
           FROM fa_depreciation_runs WHERE company_id = $1 AND id = $2 FOR UPDATE`, [actor.companyId, runId]);
      const run = r.rows[0];
      if (!run) throw new FixedAssetError("Depreciation run not found.", 404);
      if (run.status === "POSTED") throw new FixedAssetError("This depreciation run is already posted.", 409);

      const period = { start: String(run.period_start_text), end: "" };
      period.end = monthBounds(period.start).end;
      const label = periodLabel(period.start);

      // Lock the assets of the run and recalculate
      const entryAssets = await c.query(`SELECT asset_id FROM fa_depreciation_entries WHERE run_id = $1`, [runId]);
      const ids = entryAssets.rows.map((x) => x.asset_id);
      await c.query(`SELECT id FROM fa_assets WHERE id = ANY($1::uuid[]) FOR UPDATE`, [ids]);
      const assets = (await assetsForPeriod(c, actor.companyId, period, {})).filter((a) => ids.includes(a.id));
      const due = assets.map((a) => lineFor(a, period)).filter((l) => l.state === "DUE" && l.amount > 0);
      if (!due.length) throw new FixedAssetError("None of the assets in this run is still due. Run the month again.", 422);

      const { gl, missing } = await journalLines(c, actor.companyId, due, label);
      if (missing.length) {
        throw new FixedAssetError(
          `Set the Depreciation Expense and Accumulated Depreciation accounts on these categories (Setup › Fixed Assets): ${missing.join(", ")}.`,
          422,
        );
      }

      const postingDate = String(run.posting_date_text);
      const journal = await postFaJournal(c, actor, {
        date: postingDate,
        type: "FA_DEPRECIATION",
        reference: run.run_no,
        sourceId: runId,
        description: `Depreciation ${label} (${run.run_no})`,
        lines: gl,
      });

      await c.query(`DELETE FROM fa_depreciation_entries WHERE run_id = $1`, [runId]);
      for (const l of due) {
        await c.query(
          `INSERT INTO fa_depreciation_entries
             (company_id, run_id, asset_id, category_id, period_start, period_end, opening_nbv, amount, accumulated_after, closing_nbv, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'POSTED')`,
          [actor.companyId, runId, l.asset_id, l.category_id, period.start, period.end, l.opening_nbv, l.amount, l.accumulated_after, l.closing_nbv],
        );
        await c.query(
          `UPDATE fa_assets SET
             accumulated_depreciation = accumulated_depreciation + $2,
             last_depreciation_date = $3,
             status = CASE WHEN purchase_cost + revaluation_amount - (accumulated_depreciation + $2) <= residual_value + 0.005 THEN 'FULLY_DEPRECIATED' ELSE status END,
             updated_at = now()
           WHERE id = $1`,
          [l.asset_id, l.amount, period.end],
        );
        await addHistory(c, actor, l.asset_id, {
          type: "DEPRECIATED",
          date: postingDate,
          referenceType: "DEPRECIATION_RUN",
          referenceId: runId,
          description: `Depreciation ${label}: ${l.amount.toFixed(2)} (book value ${l.closing_nbv.toFixed(2)})`,
        });
      }

      const total = round2(due.reduce((s, l) => s + l.amount, 0));
      const done = await c.query(
        `UPDATE fa_depreciation_runs SET status = 'POSTED', asset_count = $2, total_amount = $3, journal_entry_id = $4,
                journal_entry_no = $5, posted_by = $6, posted_at = now(), updated_at = now()
          WHERE id = $1 RETURNING id`,
        [runId, due.length, total, journal.id, journal.entry_no, actor.userId],
      );
      const out = await c.query(`${RUN_SELECT} WHERE id = $1`, [done.rows[0].id]);
      return out.rows[0];
    });
  },

  async deleteRun(companyId: string, runId: string): Promise<void> {
    await withTransaction(async (c) => {
      const r = await c.query(`SELECT status FROM fa_depreciation_runs WHERE company_id = $1 AND id = $2 FOR UPDATE`, [companyId, runId]);
      if (!r.rows.length) throw new FixedAssetError("Depreciation run not found.", 404);
      if (r.rows[0].status === "POSTED") throw new FixedAssetError("A posted run cannot be deleted.", 409);
      await c.query(`DELETE FROM fa_depreciation_runs WHERE id = $1`, [runId]);
    });
  },
};
