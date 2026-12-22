// lib/services/fixed-assets/fa-report.service.ts
//
// Fixed Asset reports (Reports › Fixed Assets). Every query is scoped to the signed-in company.
//
//   depreciation – per asset: book value at the start, depreciation posted in the period, book value at the end
//   movement     – per category: cost and depreciation brought forward, additions, disposals, carried forward
//   disposal     – posted disposals in the period with book value and gain / loss
//   transfer     – transfers in the period (from → to)
//   summary      – assets held at the To date by category, location and status
//   revaluation  – posted revaluations in the period: book value, revalued value, surplus / P&L split
//
// Cost figures include posted revaluations up to the date (IAS 16 revaluation model).
//
// Values at a date are worked out from posted depreciation (fa_depreciation_entries), so a
// report for an earlier period shows the figures as they were then.

import { pool } from "@/lib/db";
import { FixedAssetError } from "./fa-common";
import { ensureFixedAssetSchema } from "./fa-schema";

export const FA_REPORT_TYPES = ["depreciation", "movement", "disposal", "transfer", "summary", "revaluation"] as const;
export type FaReportType = (typeof FA_REPORT_TYPES)[number];

export const FA_REPORT_PERMISSION = "rpt_fixed_assets.view" as const;

export type FaReportFilters = {
  type: FaReportType;
  from: string;
  to: string;
  categoryId?: string | null;
  locationId?: string | null;
  status?: string | null;
  includeDisposed?: boolean;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ["ACTIVE", "FULLY_DEPRECIATED", "DISPOSED", "INACTIVE"];

export function parseReportFilters(raw: unknown): FaReportFilters {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const type = String(b.type ?? "") as FaReportType;
  if (!FA_REPORT_TYPES.includes(type)) throw new FixedAssetError("Choose the report type.", 400);
  const from = String(b.from ?? "");
  const to = String(b.to ?? "");
  if (!DATE.test(from) || !DATE.test(to)) throw new FixedAssetError("Choose the From and To dates.", 400);
  if (from > to) throw new FixedAssetError("The From date must be on or before the To date.", 400);
  const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  const status = typeof b.status === "string" && STATUSES.includes(b.status) ? b.status : null;
  return { type, from, to, categoryId: id(b.categoryId), locationId: id(b.locationId), status, includeDisposed: b.includeDisposed === true };
}

/** Accumulated depreciation of asset `a` up to and including `dateParam`. */
const accumAt = (dateParam: string) => `(a.opening_accumulated_depreciation + COALESCE((
    SELECT SUM(de.amount) FROM fa_depreciation_entries de
     WHERE de.asset_id = a.id AND de.status = 'POSTED' AND de.period_end <= ${dateParam}::date), 0))`;

/** Net revaluation of asset `a` posted up to and including `dateParam`. */
const revalAt = (dateParam: string) => `COALESCE((
    SELECT SUM(rl.change_amount) FROM fa_revaluation_lines rl JOIN fa_revaluations rv ON rv.id = rl.revaluation_id
     WHERE rl.asset_id = a.id AND rv.status = 'POSTED' AND rv.revaluation_date <= ${dateParam}::date), 0)`;

/** Asset filters shared by the reports. Returns SQL using a (fa_assets) and pushes params. */
function assetWhere(f: FaReportFilters, params: unknown[]): string {
  const parts = ["a.company_id = $1", "a.deleted_at IS NULL"];
  if (f.categoryId) {
    params.push(f.categoryId);
    parts.push(`a.category_id = $${params.length}`);
  }
  if (f.locationId) {
    params.push(f.locationId);
    parts.push(`a.location_id = $${params.length}`);
  }
  if (f.status) {
    params.push(f.status);
    parts.push(`a.status = $${params.length}`);
  }
  return parts.join(" AND ");
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

async function currencyCode(companyId: string): Promise<string> {
  const { rows } = await pool.query<{ code: string }>(
    `SELECT bc.code FROM company_currencies bcc JOIN currencies bc ON bc.id = bcc.currency_id
      WHERE bcc.company_id = $1 AND bcc.is_base = true LIMIT 1`,
    [companyId],
  );
  return rows[0]?.code || "GBP";
}

export const FaReportService = {
  async run(companyId: string, f: FaReportFilters) {
    await ensureFixedAssetSchema();
    const base = { type: f.type, from: f.from, to: f.to, currencyCode: await currencyCode(companyId) };
    switch (f.type) {
      case "depreciation":
        return { ...base, rows: await depreciation(companyId, f) };
      case "movement":
        return { ...base, rows: await movement(companyId, f) };
      case "disposal":
        return { ...base, rows: await disposals(companyId, f) };
      case "transfer":
        return { ...base, rows: await transfers(companyId, f) };
      case "revaluation":
        return { ...base, rows: await revaluations(companyId, f) };
      default:
        return { ...base, rows: await summary(companyId, f) };
    }
  },
};

/* ------------------------------------------------------------------ depreciation schedule */

async function depreciation(companyId: string, f: FaReportFilters) {
  const params: unknown[] = [companyId];
  const where = assetWhere(f, params);
  params.push(f.from, f.to);
  const pFrom = `$${params.length - 1}`;
  const pTo = `$${params.length}`;
  const disposedRule = f.includeDisposed ? "" : `AND (a.disposed_on IS NULL OR a.disposed_on > ${pTo}::date)`;
  const { rows } = await pool.query(
    `SELECT a.id, a.asset_no, a.name, c.name AS category_name, loc.name AS location_name, a.status,
            a.depreciation_method, a.useful_life_years::float8 AS useful_life_years,
            a.purchase_date::text AS purchase_date, a.depreciation_start_date::text AS depreciation_start_date,
            a.disposed_on::text AS disposed_on,
            (a.purchase_cost + ${revalAt(pTo)})::float8 AS cost, a.residual_value::float8 AS residual,
            (a.purchase_cost + ${revalAt(`(${pFrom}::date - 1)`)})::float8 AS opening_cost,
            ${accumAt(`(${pFrom}::date - 1)`)}::float8 AS opening_accum,
            COALESCE((SELECT SUM(de.amount) FROM fa_depreciation_entries de
                       WHERE de.asset_id = a.id AND de.status = 'POSTED'
                         AND de.period_end BETWEEN ${pFrom}::date AND ${pTo}::date), 0)::float8 AS charge,
            COALESCE((SELECT COUNT(*) FROM fa_depreciation_entries de
                       WHERE de.asset_id = a.id AND de.status = 'POSTED'
                         AND de.period_end BETWEEN ${pFrom}::date AND ${pTo}::date), 0)::int AS months,
            ${accumAt(pTo)}::float8 AS closing_accum,
            (SELECT MAX(de.period_end)::text FROM fa_depreciation_entries de
              WHERE de.asset_id = a.id AND de.status = 'POSTED' AND de.period_end <= ${pTo}::date) AS last_run
       FROM fa_assets a
       JOIN fa_categories c ON c.id = a.category_id
       LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
      WHERE ${where} AND a.depreciation_method <> 'NONE' AND a.purchase_date <= ${pTo}::date ${disposedRule}
      ORDER BY c.name, a.asset_no`,
    params,
  );
  return rows.map((r) => ({
    ...r,
    cost: num(r.cost),
    residual: num(r.residual),
    opening_accum: num(r.opening_accum),
    charge: num(r.charge),
    closing_accum: num(r.closing_accum),
    opening_nbv: num(r.opening_cost - r.opening_accum),
    closing_nbv: num(r.cost - r.closing_accum),
  }));
}

/* ------------------------------------------------------------------ movement schedule */

async function movement(companyId: string, f: FaReportFilters) {
  const params: unknown[] = [companyId];
  const where = assetWhere(f, params);
  params.push(f.from, f.to);
  const pFrom = `$${params.length - 1}`;
  const pTo = `$${params.length}`;
  // Per asset, then summed by category
  const { rows } = await pool.query(
    `WITH x AS (
       SELECT a.id, a.category_id, a.purchase_cost::float8 AS cost,
              (a.purchase_cost + ${revalAt(`(${pFrom}::date - 1)`)})::float8 AS cost_bf,
              (a.purchase_cost + ${revalAt(pTo)})::float8 AS cost_cf,
              COALESCE((SELECT SUM(rl.change_amount) FROM fa_revaluation_lines rl JOIN fa_revaluations rv ON rv.id = rl.revaluation_id
                         WHERE rl.asset_id = a.id AND rv.status = 'POSTED'
                           AND rv.revaluation_date BETWEEN ${pFrom}::date AND ${pTo}::date), 0)::float8 AS reval,
              (a.purchase_date < ${pFrom}::date AND (a.disposed_on IS NULL OR a.disposed_on >= ${pFrom}::date)) AS held_at_start,
              (a.purchase_date BETWEEN ${pFrom}::date AND ${pTo}::date) AS added,
              (a.disposed_on BETWEEN ${pFrom}::date AND ${pTo}::date) AS disposed,
              ${accumAt(`(${pFrom}::date - 1)`)}::float8 AS acc_start,
              COALESCE((SELECT SUM(de.amount) FROM fa_depreciation_entries de
                         WHERE de.asset_id = a.id AND de.status = 'POSTED'
                           AND de.period_end BETWEEN ${pFrom}::date AND ${pTo}::date), 0)::float8 AS charge,
              ${accumAt(pTo)}::float8 AS acc_end
         FROM fa_assets a
        WHERE ${where} AND a.purchase_date <= ${pTo}::date AND (a.disposed_on IS NULL OR a.disposed_on >= ${pFrom}::date)
     )
     SELECT c.id AS category_id, c.name AS category_name,
            COUNT(*) FILTER (WHERE x.held_at_start)::int AS count_start,
            COUNT(*) FILTER (WHERE x.added)::int AS count_added,
            COUNT(*) FILTER (WHERE x.disposed)::int AS count_disposed,
            COALESCE(SUM(x.cost_bf) FILTER (WHERE x.held_at_start), 0)::float8 AS cost_start,
            COALESCE(SUM(x.cost) FILTER (WHERE x.added), 0)::float8 AS cost_added,
            COALESCE(SUM(x.reval), 0)::float8 AS cost_reval,
            COALESCE(SUM(x.cost_cf) FILTER (WHERE x.disposed), 0)::float8 AS cost_disposed,
            COALESCE(SUM(x.acc_start) FILTER (WHERE x.held_at_start), 0)::float8 AS acc_start,
            COALESCE(SUM(x.acc_start) FILTER (WHERE x.added), 0)::float8 AS acc_added,
            COALESCE(SUM(x.charge), 0)::float8 AS acc_charge,
            COALESCE(SUM(x.acc_end) FILTER (WHERE x.disposed), 0)::float8 AS acc_disposed,
            COALESCE(SUM(x.acc_end) FILTER (WHERE NOT x.disposed OR x.disposed IS NULL), 0)::float8 AS acc_end
       FROM x JOIN fa_categories c ON c.id = x.category_id
      GROUP BY c.id, c.name
      ORDER BY c.name`,
    params,
  );
  return rows.map((r) => {
    const costEnd = num(r.cost_start + r.cost_added + r.cost_reval - r.cost_disposed);
    return {
      category_id: r.category_id,
      category_name: r.category_name,
      count_start: r.count_start,
      count_added: r.count_added,
      count_disposed: r.count_disposed,
      count_end: r.count_start + r.count_added - r.count_disposed,
      cost_start: num(r.cost_start),
      cost_added: num(r.cost_added),
      /** Net revaluations posted in the period. */
      cost_reval: num(r.cost_reval),
      cost_disposed: num(r.cost_disposed),
      cost_end: costEnd,
      acc_start: num(r.acc_start),
      acc_charge: num(r.acc_charge),
      /** Depreciation brought in with assets added in the period (opening depreciation). */
      acc_added: num(r.acc_added),
      acc_disposed: num(r.acc_disposed),
      acc_end: num(r.acc_end),
      nbv_start: num(r.cost_start - r.acc_start),
      nbv_end: num(costEnd - r.acc_end),
    };
  });
}

/* ------------------------------------------------------------------ disposals */

async function disposals(companyId: string, f: FaReportFilters) {
  const params: unknown[] = [companyId];
  const where = assetWhere({ ...f, status: null }, params);
  params.push(f.from, f.to);
  const { rows } = await pool.query(
    `SELECT d.id, d.disposal_no, d.disposal_date::text AS disposal_date, a.id AS asset_id, a.asset_no, a.name AS asset_name,
            c.name AS category_name, loc.name AS location_name, d.disposal_type,
            COALESCE(p.name, d.disposal_to_name) AS disposal_to,
            d.cost_at_disposal::float8 AS cost, d.accumulated_at_disposal::float8 AS accumulated,
            d.book_value_at_disposal::float8 AS book_value, d.disposal_value::float8 AS proceeds,
            d.gain_loss::float8 AS gain_loss, d.journal_entry_no
       FROM fa_disposals d
       JOIN fa_assets a ON a.id = d.asset_id
       JOIN fa_categories c ON c.id = a.category_id
       LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
       LEFT JOIN parties p ON p.id = d.disposal_to_party_id
      WHERE ${where.replace("a.deleted_at IS NULL", "TRUE")} AND d.company_id = $1 AND d.status = 'POSTED'
        AND d.disposal_date BETWEEN $${params.length - 1}::date AND $${params.length}::date
      ORDER BY d.disposal_date, d.disposal_no`,
    params,
  );
  return rows.map((r) => ({
    ...r,
    cost: num(r.cost),
    accumulated: num(r.accumulated),
    book_value: num(r.book_value),
    proceeds: num(r.proceeds),
    gain_loss: num(r.gain_loss),
  }));
}

/* ------------------------------------------------------------------ transfers */

async function transfers(companyId: string, f: FaReportFilters) {
  const params: unknown[] = [companyId];
  const where = assetWhere({ ...f, locationId: null }, params);
  let locationRule = "";
  if (f.locationId) {
    // A transfer in or out of the chosen location
    params.push(f.locationId);
    locationRule = `AND (t.from_location_id = $${params.length} OR t.to_location_id = $${params.length})`;
  }
  const disposedRule = f.includeDisposed ? "" : "AND a.status <> 'DISPOSED'";
  params.push(f.from, f.to);
  const emp = (alias: string) => `NULLIF(COALESCE(NULLIF(${alias}.display_name, ''), CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '')`;
  const { rows } = await pool.query(
    `SELECT t.id, t.transfer_no, t.transfer_date::text AS transfer_date, a.id AS asset_id, a.asset_no, a.name AS asset_name,
            c.name AS category_name, fl.name AS from_location, tl.name AS to_location,
            fd.name AS from_department, td.name AS to_department,
            ${emp("fe")} AS from_custodian, ${emp("te")} AS to_custodian,
            t.reason, t.book_value::float8 AS book_value, t.status, t.created_by_name
       FROM fa_transfers t
       JOIN fa_assets a ON a.id = t.asset_id
       JOIN fa_categories c ON c.id = a.category_id
       LEFT JOIN fa_setup_lists fl ON fl.id = t.from_location_id
       LEFT JOIN fa_setup_lists tl ON tl.id = t.to_location_id
       LEFT JOIN fa_setup_lists fd ON fd.id = t.from_department_id
       LEFT JOIN fa_setup_lists td ON td.id = t.to_department_id
       LEFT JOIN employees fe ON fe.id = t.from_custodian_id
       LEFT JOIN employees te ON te.id = t.to_custodian_id
      WHERE ${where} AND t.company_id = $1 ${locationRule} ${disposedRule}
        AND t.transfer_date BETWEEN $${params.length - 1}::date AND $${params.length}::date
      ORDER BY t.transfer_date, t.transfer_no`,
    params,
  );
  return rows.map((r) => ({ ...r, book_value: num(r.book_value) }));
}

/* ------------------------------------------------------------------ revaluations */

async function revaluations(companyId: string, f: FaReportFilters) {
  const params: unknown[] = [companyId];
  const where = assetWhere(f, params);
  const disposedRule = f.includeDisposed ? "" : "AND a.status <> 'DISPOSED'";
  params.push(f.from, f.to);
  const { rows } = await pool.query(
    `SELECT l.id, r.id AS revaluation_id, r.revaluation_no, r.revaluation_date::text AS revaluation_date, r.method,
            a.id AS asset_id, a.asset_no, a.name AS asset_name, c.name AS category_name, loc.name AS location_name,
            l.cost_at::float8 AS cost, l.accumulated_at::float8 AS accumulated,
            l.book_value::float8 AS book_value, l.revalued_value::float8 AS revalued_value, l.change_amount::float8 AS change_amount,
            l.to_surplus::float8 AS to_surplus, l.from_surplus::float8 AS from_surplus,
            l.to_pl::float8 AS to_pl, l.pl_reversed::float8 AS pl_reversed, l.months_remaining,
            NULLIF(CONCAT_WS(' – ', sa.code, sa.name), '') AS surplus_account, r.journal_entry_no, r.remarks
       FROM fa_revaluation_lines l
       JOIN fa_revaluations r ON r.id = l.revaluation_id
       JOIN fa_assets a ON a.id = l.asset_id
       JOIN fa_categories c ON c.id = a.category_id
       LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
       LEFT JOIN chart_of_accounts sa ON sa.id = r.surplus_account_id
      WHERE ${where.replace("a.deleted_at IS NULL", "TRUE")} AND r.company_id = $1 AND r.status = 'POSTED' ${disposedRule}
        AND r.revaluation_date BETWEEN $${params.length - 1}::date AND $${params.length}::date
      ORDER BY r.revaluation_date, r.revaluation_no, a.asset_no`,
    params,
  );
  return rows.map((r) => ({
    ...r,
    cost: num(r.cost),
    accumulated: num(r.accumulated),
    book_value: num(r.book_value),
    revalued_value: num(r.revalued_value),
    change_amount: num(r.change_amount),
    change_percent: num(r.book_value) ? num((Number(r.change_amount) / Number(r.book_value)) * 100) : 0,
    to_surplus: num(r.to_surplus),
    from_surplus: num(r.from_surplus),
    to_pl: num(r.to_pl),
    pl_reversed: num(r.pl_reversed),
  }));
}

/* ------------------------------------------------------------------ summary at the To date */

async function summary(companyId: string, f: FaReportFilters) {
  const params: unknown[] = [companyId];
  const where = assetWhere(f, params);
  params.push(f.to);
  const pTo = `$${params.length}`;
  const disposedRule = f.includeDisposed ? "" : `AND (a.disposed_on IS NULL OR a.disposed_on > ${pTo}::date)`;
  const { rows } = await pool.query(
    `SELECT a.id, a.asset_no, a.name, a.status, a.disposed_on::text AS disposed_on,
            c.name AS category_name, COALESCE(loc.name, '—') AS location_name,
            a.purchase_date::text AS purchase_date, (a.purchase_cost + ${revalAt(pTo)})::float8 AS cost,
            ${accumAt(pTo)}::float8 AS accumulated
       FROM fa_assets a
       JOIN fa_categories c ON c.id = a.category_id
       LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
      WHERE ${where} AND a.purchase_date <= ${pTo}::date ${disposedRule}
      ORDER BY c.name, a.asset_no`,
    params,
  );
  return rows.map((r) => ({
    ...r,
    cost: num(r.cost),
    accumulated: num(r.accumulated),
    nbv: num(r.cost - r.accumulated),
  }));
}

/* ------------------------------------------------------------------ permission */

let permissionReady: Promise<void> | null = null;

/**
 * Registers "Fixed Asset Reports → View / Export" for Setup › Roles (once per server).
 * Company admins always have access; other users need a role with the permission.
 */
export function ensureFaReportPermission(): Promise<void> {
  if (!permissionReady) {
    permissionReady = (async () => {
      await pool.query(
        `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
         SELECT 'rpt_fixed_assets', 'Fixed Asset Reports', 'RFA', 1, 4, true,
                (SELECT parent_module FROM ref_modules WHERE name LIKE 'rpt\\_%' AND parent_module IS NOT NULL LIMIT 1)
         WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = 'rpt_fixed_assets')`,
      );
      for (const [action, label] of [
        ["view", "View fixed asset reports"],
        ["export", "Export fixed asset reports"],
      ] as const) {
        const code = `rpt_fixed_assets.${action}`;
        const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
        if (exists.rowCount) continue;
        try {
          await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ('rpt_fixed_assets', $1, $2, $3)`, [
            action,
            code,
            label,
          ]);
        } catch {
          // auth_permissions.id has no default on some databases
          await pool.query(
            `INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'rpt_fixed_assets', $1, $2, $3)`,
            [action, code, label],
          );
        }
      }
    })().catch((error: unknown) => {
      permissionReady = null;
      console.warn("[fixed assets] could not register the report permission:", error);
    });
  }
  return permissionReady;
}
