// lib/services/fixed-assets/fa-asset.service.ts
//
// The asset register: listing (DataTable), summary cards, create / update / delete,
// history, projected depreciation schedule, and the Fixed Assets dashboard.

import type { PoolClient } from "pg";

import { EMPLOYEE_NAME } from "@/lib/services/hr/hr-scope";
import { faAssetSchema, type FaAssetInput } from "@/lib/validations/fixed-asset.schema";
import type { FetchParams, FetchResponse } from "@/types/table";
import type {
  FaAsset,
  FaAssetFilters,
  FaAssetListRow,
  FaAssetStatus,
  FaAssetSummary,
  FaDashboard,
  FaHistoryEntry,
  FaScheduleRow,
} from "@/types/fixed-asset";
import {
  FixedAssetError,
  addHistory,
  monthBounds,
  monthlyDepreciation,
  periodIndex,
  rbYearJoin,
  reducingRate,
  nextMonthStart,
  nextNumber,
  num,
  query,
  round2,
  withTransaction,
  type FaActor,
} from "./fa-common";

/* ------------------------------------------------------------------ */
/* Select + mapping                                                    */
/* ------------------------------------------------------------------ */

/** The next month to depreciate: after the last posted run, else the first depreciation month. */
const NEXT_PERIOD = `COALESCE((date_trunc('month', a.last_depreciation_date) + interval '1 month')::date, date_trunc('month', a.depreciation_start_date)::date)`;

const ASSET_SELECT = `
  SELECT a.*,
         a.purchase_date::text AS purchase_date,
         a.depreciation_start_date::text AS depreciation_start_date,
         a.last_depreciation_date::text AS last_depreciation_date,
         a.last_revaluation_date::text AS last_revaluation_date,
         a.disposed_on::text AS disposed_on,
         c.name AS category_name, c.icon AS category_icon,
         sc.name AS sub_category_name,
         loc.name AS location_name,
         dep.name AS department_name,
         ${EMPLOYEE_NAME} AS custodian_name,
         p.name AS supplier_name, p.supplier_code,
         img.file_path AS image_url,
         ry.year_open_nbv, ry.year_open_period
    FROM fa_assets a
    JOIN fa_categories c ON c.id = a.category_id
    LEFT JOIN fa_sub_categories sc ON sc.id = a.sub_category_id
    LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
    LEFT JOIN fa_setup_lists dep ON dep.id = a.department_id
    LEFT JOIN employees e ON e.id = a.custodian_employee_id
    LEFT JOIN parties p ON p.id = a.supplier_id
    LEFT JOIN LATERAL (
      SELECT at.file_path
        FROM attachments at
       WHERE at.company_id = a.company_id AND at.module = 'fixed_asset'
         AND at.record_id::text = a.id::text AND at.mime_type LIKE 'image/%'
       ORDER BY at.created_at DESC
       LIMIT 1
    ) img ON true
    ${rbYearJoin(NEXT_PERIOD)}`;

type Row = Record<string, unknown>;

export function mapAsset(r: Row): FaAsset {
  const cost = num(r.purchase_cost);
  const revaluation = num(r.revaluation_amount);
  const carrying = round2(cost + revaluation);
  const accumulated = num(r.accumulated_depreciation);
  const residual = num(r.residual_value);
  const method = r.depreciation_method as FaAsset["depreciation_method"];
  const status = r.status as FaAssetStatus;
  const life = num(r.useful_life_years);
  const last = (r.last_depreciation_date as string | null) ?? null;
  const start = String(r.depreciation_start_date ?? "");
  const nextPeriod = start ? (last ? nextMonthStart(last) : monthBounds(start).start) : "";
  const monthly =
    status === "ACTIVE"
      ? monthlyDepreciation({
          method,
          cost: carrying,
          residual,
          usefulLifeYears: life,
          reducingRate: r.reducing_rate == null ? null : num(r.reducing_rate),
          accumulated,
          rebaseAmount: r.reval_base == null ? null : num(r.reval_base),
          rebaseMonths: r.reval_months == null ? null : Number(r.reval_months),
          periodIndex: nextPeriod ? periodIndex(start, nextPeriod) : 0,
          yearOpeningNbv: r.year_open_nbv == null ? null : num(r.year_open_nbv),
          yearOpeningIndex: r.year_open_period && start ? periodIndex(start, String(r.year_open_period)) : null,
        })
      : 0;
  const next = monthly > 0 ? monthBounds(last ? nextMonthStart(last) : start).end : null;

  return {
    id: String(r.id),
    asset_no: String(r.asset_no ?? ""),
    name: String(r.name ?? ""),
    category_id: String(r.category_id),
    category_name: (r.category_name as string) ?? null,
    category_icon: (r.category_icon as string) ?? null,
    sub_category_id: (r.sub_category_id as string) ?? null,
    sub_category_name: (r.sub_category_name as string) ?? null,
    location_id: (r.location_id as string) ?? null,
    location_name: (r.location_name as string) ?? null,
    department_id: (r.department_id as string) ?? null,
    department_name: (r.department_name as string) ?? null,
    custodian_employee_id: (r.custodian_employee_id as string) ?? null,
    custodian_name: (r.custodian_name as string) || null,
    status,
    is_active: Boolean(r.is_active),
    purchase_date: String(r.purchase_date ?? ""),
    purchase_cost: cost,
    supplier_id: (r.supplier_id as string) ?? null,
    supplier_name: (r.supplier_name as string) ?? null,
    supplier_code: (r.supplier_code as string) ?? null,
    invoice_no: (r.invoice_no as string) ?? null,
    depreciation_method: method,
    useful_life_years: life,
    reducing_rate: r.reducing_rate == null ? null : num(r.reducing_rate),
    residual_value: residual,
    depreciation_start_date: start,
    opening_accumulated_depreciation: num(r.opening_accumulated_depreciation),
    accumulated_depreciation: accumulated,
    net_book_value: num(r.net_book_value),
    revaluation_amount: revaluation,
    revaluation_reserve: num(r.revaluation_reserve),
    carrying_cost: carrying,
    last_revaluation_date: (r.last_revaluation_date as string) ?? null,
    reval_base: r.reval_base == null ? null : num(r.reval_base),
    reval_months: r.reval_months == null ? null : Number(r.reval_months),
    last_depreciation_date: last,
    monthly_depreciation: monthly,
    reducing_rate_used:
      method === "REDUCING_BALANCE"
        ? reducingRate({ cost: carrying, residual, usefulLifeYears: life, reducingRate: r.reducing_rate == null ? null : num(r.reducing_rate) })
        : null,
    next_depreciation_date: next,
    serial_no: (r.serial_no as string) ?? null,
    model: (r.model as string) ?? null,
    registration_no: (r.registration_no as string) ?? null,
    remarks: (r.remarks as string) ?? null,
    disposed_on: (r.disposed_on as string) ?? null,
    image_url: (r.image_url as string) ?? null,
    created_at: String(r.created_at ?? ""),
    updated_at: String(r.updated_at ?? ""),
  };
}

/** WHERE for the register filters; returns SQL and pushes params. */
function filterSql(filters: FaAssetFilters, params: unknown[]): string {
  const parts = ["a.company_id = $1", "a.deleted_at IS NULL"];
  const search = (filters.search ?? "").trim();
  if (search) {
    params.push(`%${search}%`);
    const i = params.length;
    parts.push(`(a.asset_no ILIKE $${i} OR a.name ILIKE $${i} OR a.serial_no ILIKE $${i} OR a.registration_no ILIKE $${i} OR a.model ILIKE $${i})`);
  }
  if (filters.categoryId) {
    params.push(filters.categoryId);
    parts.push(`a.category_id = $${params.length}`);
  }
  if (filters.locationId) {
    params.push(filters.locationId);
    parts.push(`a.location_id = $${params.length}`);
  }
  if (filters.status && filters.status !== "ALL") {
    params.push(filters.status);
    parts.push(`a.status = $${params.length}`);
  }
  if (filters.excludeDisposed) parts.push("a.status <> 'DISPOSED'");
  return parts.join(" AND ");
}

/** Column filters from the DataTable (text contains, number / date ranges). */
const FILTERABLE: Record<string, { sql: string; type: "text" | "exact" | "number" | "date" }> = {
  asset_no: { sql: "a.asset_no", type: "text" },
  name: { sql: "a.name", type: "text" },
  category_name: { sql: "c.name", type: "text" },
  location_name: { sql: "loc.name", type: "text" },
  department_name: { sql: "dep.name", type: "text" },
  custodian_name: { sql: EMPLOYEE_NAME, type: "text" },
  serial_no: { sql: "a.serial_no", type: "text" },
  status: { sql: "a.status", type: "exact" },
  purchase_date: { sql: "a.purchase_date", type: "date" },
  purchase_cost: { sql: "a.purchase_cost", type: "number" },
  accumulated_depreciation: { sql: "a.accumulated_depreciation", type: "number" },
  net_book_value: { sql: "a.net_book_value", type: "number" },
};

const SORTABLE: Record<string, string> = {
  asset_no: "a.asset_no",
  name: "lower(a.name)",
  category_name: "lower(c.name)",
  location_name: "lower(loc.name)",
  purchase_date: "a.purchase_date",
  purchase_cost: "a.purchase_cost",
  accumulated_depreciation: "a.accumulated_depreciation",
  net_book_value: "a.net_book_value",
  status: "a.status",
};

/* ------------------------------------------------------------------ */
/* Validation of references                                            */
/* ------------------------------------------------------------------ */

async function checkReferences(client: PoolClient, companyId: string, d: FaAssetInput) {
  const { rows } = await client.query(
    `SELECT
       EXISTS (SELECT 1 FROM fa_categories WHERE company_id = $1 AND id = $2) AS category,
       ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM fa_sub_categories WHERE company_id = $1 AND id = $3 AND category_id = $2)) AS sub_category,
       EXISTS (SELECT 1 FROM fa_setup_lists WHERE company_id = $1 AND id = $4 AND list_type = 'locations') AS location,
       ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM fa_setup_lists WHERE company_id = $1 AND id = $5 AND list_type = 'departments')) AS department,
       ($6::uuid IS NULL OR EXISTS (SELECT 1 FROM employees WHERE company_id = $1 AND id = $6)) AS custodian,
       ($7::uuid IS NULL OR EXISTS (SELECT 1 FROM parties WHERE company_id = $1 AND id = $7)) AS supplier`,
    [companyId, d.category_id, d.sub_category_id, d.location_id, d.department_id, d.custodian_employee_id, d.supplier_id],
  );
  const r = rows[0];
  if (!r.category) throw new FixedAssetError("Category not found.", 422);
  if (!r.sub_category) throw new FixedAssetError("The sub-category does not belong to this category.", 422);
  if (!r.location) throw new FixedAssetError("Location not found.", 422);
  if (!r.department) throw new FixedAssetError("Department not found.", 422);
  if (!r.custodian) throw new FixedAssetError("Custodian (employee) not found.", 422);
  if (!r.supplier) throw new FixedAssetError("Supplier not found.", 422);
}

function parseAsset(raw: unknown): FaAssetInput {
  const r = faAssetSchema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    const err = new FixedAssetError(issue?.message ?? "Invalid asset data.", 422);
    (err as FixedAssetError & { field?: string }).field = issue?.path.map(String).join(".");
    throw err;
  }
  return r.data;
}

/** Status from the active flag and what is left to depreciate. */
function statusFor(
  d: Pick<FaAssetInput, "is_active" | "depreciation_method" | "purchase_cost" | "residual_value">,
  accumulated: number,
  revaluation = 0,
): FaAssetStatus {
  if (!d.is_active) return "INACTIVE";
  if (d.depreciation_method !== "NONE" && accumulated > 0 && d.purchase_cost + revaluation - accumulated <= d.residual_value + 0.005) return "FULLY_DEPRECIATED";
  return "ACTIVE";
}

async function getOne(client: PoolClient, companyId: string, id: string, lock = false): Promise<FaAsset> {
  const { rows } = await client.query(
    `${ASSET_SELECT} WHERE a.company_id = $1 AND a.id = $2 AND a.deleted_at IS NULL ${lock ? "FOR UPDATE OF a" : ""}`,
    [companyId, id],
  );
  if (!rows.length) throw new FixedAssetError("Asset not found.", 404);
  return mapAsset(rows[0]);
}

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

export const FaAssetService = {
  getOne,

  /** DataTable listing with the register filters. */
  async listing(companyId: string, params: FetchParams & { register?: FaAssetFilters }): Promise<FetchResponse<FaAssetListRow>> {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const values: unknown[] = [companyId];
    let where = filterSql({ ...(params.register ?? {}), search: params.search?.trim() ? params.search : params.register?.search }, values);

    for (const [key, f] of Object.entries(params.filters ?? {})) {
      const col = FILTERABLE[key];
      if (!col || !f) continue;
      if (col.type === "exact") {
        if (f.value !== undefined && String(f.value).trim() !== "") {
          values.push(String(f.value).trim());
          where += ` AND ${col.sql} = $${values.length}`;
        }
      } else if (col.type === "text") {
        if (f.value === undefined || String(f.value).trim() === "") continue;
        values.push(`%${String(f.value).trim()}%`);
        where += ` AND ${col.sql}::text ILIKE $${values.length}`;
      } else {
        if (f.from !== undefined && f.from !== "") {
          values.push(f.from);
          where += ` AND ${col.sql} >= $${values.length}`;
        }
        if (f.to !== undefined && f.to !== "") {
          values.push(f.to);
          where += ` AND ${col.sql} <= $${values.length}`;
        }
      }
    }

    const sortKey = params.sortBy || params.sortColumn || "";
    const sort = SORTABLE[sortKey] ?? "a.asset_no";
    const dir = String(params.sortOrder ?? (SORTABLE[sortKey] ? "asc" : "desc")).toUpperCase() === "ASC" ? "ASC" : "DESC";

    const from = `
      FROM fa_assets a
      JOIN fa_categories c ON c.id = a.category_id
      LEFT JOIN fa_sub_categories sc ON sc.id = a.sub_category_id
      LEFT JOIN fa_setup_lists loc ON loc.id = a.location_id
      LEFT JOIN fa_setup_lists dep ON dep.id = a.department_id
      LEFT JOIN employees e ON e.id = a.custodian_employee_id
      WHERE ${where}`;

    const [count, rows] = await Promise.all([
      query<{ total: number }>(`SELECT COUNT(*)::int AS total ${from}`, values),
      query(
        `SELECT a.id, a.asset_no, a.name, c.name AS category_name, c.icon AS category_icon, sc.name AS sub_category_name,
                loc.name AS location_name, dep.name AS department_name, ${EMPLOYEE_NAME} AS custodian_name,
                a.status, a.is_active, a.purchase_date::text AS purchase_date,
                (a.purchase_cost + a.revaluation_amount)::float8 AS purchase_cost, a.accumulated_depreciation::float8 AS accumulated_depreciation,
                a.net_book_value::float8 AS net_book_value, a.depreciation_method, a.serial_no
         ${from}
         ORDER BY ${sort} ${dir}, a.asset_no DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, pageSize, (page - 1) * pageSize],
      ),
    ]);

    return { data: rows as unknown as FaAssetListRow[], totalRecords: count[0]?.total ?? 0 };
  },

  /** The register's summary cards (same filters as the table). */
  async summary(companyId: string, filters: FaAssetFilters = {}): Promise<FaAssetSummary> {
    const values: unknown[] = [companyId];
    const where = filterSql(filters, values);
    const yearStart = `${new Date().getFullYear()}-01-01`;
    values.push(yearStart);
    const y = values.length;
    const rows = await query(
      `SELECT COUNT(*)::int AS total,
              COALESCE(SUM(a.purchase_cost + a.revaluation_amount), 0)::float8 AS cost,
              COALESCE(SUM(a.accumulated_depreciation), 0)::float8 AS accumulated,
              COALESCE(SUM(a.net_book_value), 0)::float8 AS nbv,
              (SELECT bc.code FROM company_currencies bcc JOIN currencies bc ON bc.id = bcc.currency_id
                WHERE bcc.company_id = $1 AND bcc.is_base = true LIMIT 1) AS currency_code,
              COALESCE((SELECT SUM(de.amount) FROM fa_depreciation_entries de
                         WHERE de.status = 'POSTED' AND de.period_start >= $${y}::date
                           AND de.asset_id IN (SELECT a.id FROM fa_assets a WHERE ${where})), 0)::float8 AS this_year
         FROM fa_assets a WHERE ${where} ${filters.status && filters.status !== "ALL" ? "" : "AND a.status <> 'DISPOSED'"}`,
      values,
    );
    const r = rows[0] ?? {};
    return {
      total: num(r.total),
      cost: num(r.cost),
      accumulated: num(r.accumulated),
      nbv: num(r.nbv),
      thisYearDepreciation: num(r.this_year),
      currencyCode: (r.currency_code as string) || "GBP",
    };
  },

  async get(companyId: string, id: string): Promise<FaAsset> {
    return withTransaction((c) => getOne(c, companyId, id));
  },

  async create(actor: FaActor, raw: unknown): Promise<FaAsset> {
    return withTransaction((c) => FaAssetService.createWith(c, actor, raw));
  },

  /** Same as create, inside the caller's transaction (used by the import). */
  async createWith(c: PoolClient, actor: FaActor, raw: unknown): Promise<FaAsset> {
    const d = parseAsset(raw);
    await checkReferences(c, actor.companyId, d);
    const assetNo = d.asset_no || (await nextNumber(c, actor.companyId, "asset"));
    const dup = await c.query(`SELECT 1 FROM fa_assets WHERE company_id = $1 AND asset_no = $2`, [actor.companyId, assetNo]);
    if (dup.rows.length) throw new FixedAssetError(`Asset No. ${assetNo} is already used.`, 409);

    const accumulated = d.opening_accumulated_depreciation;
    const { rows } = await c.query(
      `INSERT INTO fa_assets (
         company_id, asset_no, name, category_id, sub_category_id, location_id, department_id, custodian_employee_id,
         status, is_active, purchase_date, purchase_cost, supplier_id, invoice_no,
         depreciation_method, useful_life_years, reducing_rate, residual_value, depreciation_start_date,
         opening_accumulated_depreciation, accumulated_depreciation,
         serial_no, model, registration_no, remarks, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$26)
       RETURNING id`,
      [
        actor.companyId,
        assetNo,
        d.name,
        d.category_id,
        d.sub_category_id,
        d.location_id,
        d.department_id,
        d.custodian_employee_id,
        statusFor(d, accumulated),
        d.is_active,
        d.purchase_date,
        d.purchase_cost,
        d.supplier_id,
        d.invoice_no,
        d.depreciation_method,
        d.useful_life_years,
        d.depreciation_method === "REDUCING_BALANCE" ? d.reducing_rate : null,
        d.residual_value,
        d.depreciation_start_date,
        d.opening_accumulated_depreciation,
        accumulated,
        d.serial_no,
        d.model,
        d.registration_no,
        d.remarks,
        actor.userId,
      ],
    );
    const id = rows[0].id as string;
    await addHistory(c, actor, id, {
      type: "CREATED",
      date: d.purchase_date,
      description: `Asset ${assetNo} registered at ${round2(d.purchase_cost).toFixed(2)}`,
    });
    return getOne(c, actor.companyId, id);
  },

  async update(actor: FaActor, id: string, raw: unknown): Promise<FaAsset> {
    return withTransaction((c) => FaAssetService.updateWith(c, actor, id, raw));
  },

  /** Same as update, inside the caller's transaction (used by the import). */
  async updateWith(c: PoolClient, actor: FaActor, id: string, raw: unknown): Promise<FaAsset> {
    const d = parseAsset(raw);
    const old = await getOne(c, actor.companyId, id, true);
    if (old.status === "DISPOSED") throw new FixedAssetError("A disposed asset cannot be changed.", 409);
    await checkReferences(c, actor.companyId, d);

    const posted = await c.query(
      `SELECT COUNT(*)::int AS n FROM fa_depreciation_entries WHERE company_id = $1 AND asset_id = $2 AND status = 'POSTED'`,
      [actor.companyId, id],
    );
    const hasPosted = (posted.rows[0]?.n ?? 0) > 0 || Boolean(old.last_revaluation_date);

    // Once depreciation or a revaluation is posted, the values it was based on are fixed
    if (hasPosted) {
      const changed: string[] = [];
      if (round2(d.purchase_cost) !== round2(old.purchase_cost)) changed.push("Purchase Cost");
      if (round2(d.residual_value) !== round2(old.residual_value)) changed.push("Residual Value");
      if (d.depreciation_method !== old.depreciation_method) changed.push("Depreciation Method");
      if (Number(d.useful_life_years) !== Number(old.useful_life_years)) changed.push("Useful Life");
      if (d.depreciation_start_date !== old.depreciation_start_date) changed.push("Depreciation Start Date");
      if (round2(d.opening_accumulated_depreciation) !== round2(old.opening_accumulated_depreciation)) changed.push("Opening Depreciation");
      if (changed.length) {
        throw new FixedAssetError(
          `${old.last_revaluation_date ? "This asset has been revalued" : "Depreciation has been posted for this asset"}, so ${changed.join(", ")} can no longer be changed.`,
          409,
        );
      }
    }

    const assetNo = d.asset_no || old.asset_no;
    if (assetNo !== old.asset_no) {
      const dup = await c.query(`SELECT 1 FROM fa_assets WHERE company_id = $1 AND asset_no = $2 AND id <> $3`, [actor.companyId, assetNo, id]);
      if (dup.rows.length) throw new FixedAssetError(`Asset No. ${assetNo} is already used.`, 409);
    }
    const accumulated = hasPosted ? old.accumulated_depreciation : d.opening_accumulated_depreciation;

    await c.query(
      `UPDATE fa_assets SET
         asset_no = $3, name = $4, category_id = $5, sub_category_id = $6, location_id = $7, department_id = $8,
         custodian_employee_id = $9, status = $10, is_active = $11, purchase_date = $12, purchase_cost = $13,
         supplier_id = $14, invoice_no = $15, depreciation_method = $16, useful_life_years = $17, reducing_rate = $18,
         residual_value = $19, depreciation_start_date = $20, opening_accumulated_depreciation = $21,
         accumulated_depreciation = $22, serial_no = $23, model = $24, registration_no = $25, remarks = $26,
         updated_by = $27, updated_at = now()
       WHERE company_id = $1 AND id = $2`,
      [
        actor.companyId,
        id,
        assetNo,
        d.name,
        d.category_id,
        d.sub_category_id,
        d.location_id,
        d.department_id,
        d.custodian_employee_id,
        statusFor(d, accumulated, old.revaluation_amount),
        d.is_active,
        d.purchase_date,
        d.purchase_cost,
        d.supplier_id,
        d.invoice_no,
        d.depreciation_method,
        d.useful_life_years,
        d.depreciation_method === "REDUCING_BALANCE" ? d.reducing_rate : null,
        d.residual_value,
        d.depreciation_start_date,
        d.opening_accumulated_depreciation,
        accumulated,
        d.serial_no,
        d.model,
        d.registration_no,
        d.remarks,
        actor.userId,
      ],
    );

    const changes: string[] = [];
    if (old.name !== d.name) changes.push(`name "${old.name}" → "${d.name}"`);
    if (old.location_id !== d.location_id) changes.push("location");
    if (old.custodian_employee_id !== (d.custodian_employee_id ?? null)) changes.push("custodian");
    if (old.is_active !== d.is_active) changes.push(d.is_active ? "made active" : "made inactive");
    await addHistory(c, actor, id, {
      type: "UPDATED",
      description: changes.length ? `Asset updated: ${changes.join(", ")}` : "Asset details updated",
    });
    return getOne(c, actor.companyId, id);
  },

  /** Soft delete; only for assets with no posted depreciation, transfer or disposal. */
  async remove(actor: FaActor, id: string): Promise<void> {
    await withTransaction(async (c) => {
      const old = await getOne(c, actor.companyId, id, true);
      const { rows } = await c.query(
        `SELECT
           EXISTS (SELECT 1 FROM fa_depreciation_entries WHERE asset_id = $1 AND status = 'POSTED') AS depreciated,
           EXISTS (SELECT 1 FROM fa_transfers WHERE asset_id = $1 AND status = 'COMPLETED') AS transferred,
           EXISTS (SELECT 1 FROM fa_disposals WHERE asset_id = $1 AND status <> 'CANCELLED') AS disposed`,
        [id],
      );
      const r = rows[0];
      if (r.depreciated || r.transferred || r.disposed) {
        throw new FixedAssetError(`${old.asset_no} has depreciation, transfers or a disposal recorded. Mark it inactive instead.`, 409);
      }
      await c.query(`DELETE FROM fa_depreciation_entries WHERE asset_id = $1 AND status = 'DRAFT'`, [id]);
      await c.query(`UPDATE fa_assets SET deleted_at = now(), updated_by = $3, updated_at = now() WHERE company_id = $1 AND id = $2`, [
        actor.companyId,
        id,
        actor.userId,
      ]);
    });
  },

  async history(companyId: string, id: string): Promise<FaHistoryEntry[]> {
    return query<FaHistoryEntry>(
      `SELECT id, event_type, event_date::text AS event_date, reference_type, reference_id, description, created_by_name, created_at
         FROM fa_asset_history WHERE company_id = $1 AND asset_id = $2
        ORDER BY created_at DESC LIMIT 200`,
      [companyId, id],
    );
  },

  /** Posted months, then the projection until the asset reaches its residual value (max 50 years). */
  async schedule(companyId: string, id: string): Promise<FaScheduleRow[]> {
    const asset = await FaAssetService.get(companyId, id);
    const postedRows = await query<{ period: string; opening_nbv: number; amount: number; accumulated_after: number; closing_nbv: number }>(
      `SELECT to_char(period_start, 'YYYY-MM') AS period, opening_nbv::float8 AS opening_nbv, amount::float8 AS amount,
              accumulated_after::float8 AS accumulated_after, closing_nbv::float8 AS closing_nbv
         FROM fa_depreciation_entries
        WHERE company_id = $1 AND asset_id = $2 AND status = 'POSTED'
        ORDER BY period_start`,
      [companyId, id],
    );
    const out: FaScheduleRow[] = postedRows.map((p) => ({
      period: p.period,
      opening_nbv: p.opening_nbv,
      amount: p.amount,
      accumulated: p.accumulated_after,
      closing_nbv: p.closing_nbv,
      posted: true,
    }));
    if (asset.status === "DISPOSED" || asset.status === "INACTIVE" || asset.depreciation_method === "NONE") return out;

    let accumulated = asset.accumulated_depreciation;
    const carrying = asset.carrying_cost;
    let periodStart = asset.last_depreciation_date ? nextMonthStart(asset.last_depreciation_date) : monthBounds(asset.depreciation_start_date).start;
    // Reducing balance: the book value each depreciation year's charge is worked from
    const startDate = asset.depreciation_start_date;
    const revaluedOn = asset.last_revaluation_date;
    let yearOpen: { nbv: number; idx: number } | null = null;
    for (const p of postedRows) {
      if (revaluedOn && `${p.period}-01` <= revaluedOn) continue;
      const idx = periodIndex(startDate, p.period);
      if (!yearOpen || Math.floor(idx / 12) !== Math.floor(yearOpen.idx / 12)) yearOpen = { nbv: p.opening_nbv, idx };
    }
    for (let i = 0; i < 600; i++) {
      const idx = periodIndex(startDate, periodStart);
      if (yearOpen && Math.floor(idx / 12) !== Math.floor(yearOpen.idx / 12)) yearOpen = null;
      const amount = monthlyDepreciation({
        method: asset.depreciation_method,
        cost: carrying,
        residual: asset.residual_value,
        usefulLifeYears: asset.useful_life_years,
        reducingRate: asset.reducing_rate,
        accumulated,
        rebaseAmount: asset.reval_base,
        rebaseMonths: asset.reval_months,
        periodIndex: idx,
        yearOpeningNbv: yearOpen?.nbv ?? null,
        yearOpeningIndex: yearOpen?.idx ?? null,
      });
      if (amount <= 0) break;
      const opening = round2(carrying - accumulated);
      if (!yearOpen) yearOpen = { nbv: opening, idx };
      accumulated = round2(accumulated + amount);
      out.push({
        period: periodStart.slice(0, 7),
        opening_nbv: opening,
        amount,
        accumulated,
        closing_nbv: round2(carrying - accumulated),
        posted: false,
      });
      periodStart = nextMonthStart(periodStart);
    }
    return out;
  },

  /** Fixed Assets dashboard. */
  async dashboard(companyId: string): Promise<FaDashboard> {
    const summary = await FaAssetService.summary(companyId, {});
    const thisYear = new Date().getFullYear();
    const years = Array.from({ length: 5 }, (_, i) => thisYear - 4 + i);

    const [trend, byCategory, recent, upcoming] = await Promise.all([
      // Cost of assets held at each year end, and their book value then
      query<{ year: number; cost: number; nbv: number }>(
        `SELECT y.year,
                COALESCE(SUM(a.purchase_cost + COALESCE((SELECT SUM(rl.change_amount) FROM fa_revaluation_lines rl JOIN fa_revaluations rv ON rv.id = rl.revaluation_id
                   WHERE rl.asset_id = a.id AND rv.status = 'POSTED' AND rv.revaluation_date <= make_date(y.year, 12, 31)), 0)), 0)::float8 AS cost,
                COALESCE(SUM(a.purchase_cost + COALESCE((SELECT SUM(rl.change_amount) FROM fa_revaluation_lines rl JOIN fa_revaluations rv ON rv.id = rl.revaluation_id
                   WHERE rl.asset_id = a.id AND rv.status = 'POSTED' AND rv.revaluation_date <= make_date(y.year, 12, 31)), 0) - a.opening_accumulated_depreciation - COALESCE((
                  SELECT SUM(de.amount) FROM fa_depreciation_entries de
                   WHERE de.asset_id = a.id AND de.status = 'POSTED' AND de.period_end <= make_date(y.year, 12, 31)), 0)), 0)::float8 AS nbv
           FROM unnest($2::int[]) AS y(year)
           LEFT JOIN fa_assets a
             ON a.company_id = $1 AND a.deleted_at IS NULL
            AND a.purchase_date <= make_date(y.year, 12, 31)
            AND (a.disposed_on IS NULL OR a.disposed_on > make_date(y.year, 12, 31))
          GROUP BY y.year ORDER BY y.year`,
        [companyId, years],
      ),
      query<{ category: string; count: number; cost: number }>(
        `SELECT c.name AS category, COUNT(*)::int AS count, COALESCE(SUM(a.purchase_cost + a.revaluation_amount), 0)::float8 AS cost
           FROM fa_assets a JOIN fa_categories c ON c.id = a.category_id
          WHERE a.company_id = $1 AND a.deleted_at IS NULL AND a.status <> 'DISPOSED'
          GROUP BY c.name ORDER BY count DESC, c.name`,
        [companyId],
      ),
      query(
        `SELECT a.id, a.asset_no, a.name, c.name AS category_name, (a.purchase_cost + a.revaluation_amount)::float8 AS purchase_cost,
                a.net_book_value::float8 AS net_book_value, a.status
           FROM fa_assets a JOIN fa_categories c ON c.id = a.category_id
          WHERE a.company_id = $1 AND a.deleted_at IS NULL
          ORDER BY a.created_at DESC LIMIT 6`,
        [companyId],
      ),
      query(`${ASSET_SELECT} WHERE a.company_id = $1 AND a.deleted_at IS NULL AND a.status = 'ACTIVE' AND a.depreciation_method <> 'NONE'`, [
        companyId,
      ]),
    ]);

    const next = upcoming
      .map(mapAsset)
      .filter((a) => a.monthly_depreciation > 0)
      .sort((a, b) => String(a.next_depreciation_date).localeCompare(String(b.next_depreciation_date)) || b.monthly_depreciation - a.monthly_depreciation)
      .slice(0, 6)
      .map((a) => ({ id: a.id, asset_no: a.asset_no, name: a.name, monthly: a.monthly_depreciation, next_date: a.next_depreciation_date }));

    return {
      summary,
      valueTrend: trend.map((t) => ({ year: Number(t.year), cost: round2(t.cost), nbv: round2(t.nbv) })),
      byCategory: byCategory.map((b) => ({ category: b.category, count: Number(b.count), cost: round2(b.cost) })),
      recent: recent.map((r) => ({
        id: String(r.id),
        asset_no: String(r.asset_no),
        name: String(r.name),
        category_name: (r.category_name as string) ?? null,
        purchase_cost: num(r.purchase_cost),
        net_book_value: num(r.net_book_value),
        status: r.status as FaAssetStatus,
      })),
      upcoming: next,
    };
  },
};
