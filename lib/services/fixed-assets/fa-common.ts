// lib/services/fixed-assets/fa-common.ts
//
// Shared helpers for the Fixed Assets services: errors, transactions, number series,
// asset history and the depreciation maths.

import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { ensureFixedAssetSchema, FA_SEQUENCES } from "./fa-schema";

export class FixedAssetError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 500 = 400,
  ) {
    super(message);
  }
}

export type FaActor = { companyId: string; userId: string | null; userName: string | null };

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureFixedAssetSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureFixedAssetSchema();
  const result = await pool.query(sql, params);
  return result.rows as T[];
}

/** Next number of a Fixed Assets series (FA-0001, TRF-0001 ...), creating the series on first use. */
export async function nextNumber(client: PoolClient, companyId: string, series: keyof typeof FA_SEQUENCES): Promise<string> {
  const s = FA_SEQUENCES[series];
  await client.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     VALUES ($1, $2, $3, $4, 0, $5)
     ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId, s.module, s.name, s.prefix, s.padding],
  );
  const { rows } = await client.query<{ code: string | null }>(`SELECT get_next_sequence($1, $2) AS code`, [companyId, s.module]);
  const code = rows[0]?.code;
  if (!code) throw new FixedAssetError(`Could not generate the ${s.name} number. Check Setup › Module Codes.`, 500);
  return code;
}

let refModulesReady = false;

/**
 * Makes the Fixed Assets number series appear in Setup › Module Codes for the company
 * (and registers them as templates for new companies) before any asset is created.
 */
export async function ensureFaSequences(companyId: string): Promise<void> {
  const series = Object.values(FA_SEQUENCES);
  if (!refModulesReady) {
    try {
      for (const s of series) {
        await pool.query(
          `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
           SELECT $1::varchar, $2::varchar, $3::varchar, 1, $4::int, true
           WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
          [s.module, s.name, s.prefix, s.padding],
        );
      }
      refModulesReady = true;
    } catch (error) {
      console.error("Fixed Assets: could not register module codes templates:", error);
    }
  }
  for (const s of series) {
    await pool.query(
      `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
       VALUES ($1, $2, $3, $4, 0, $5)
       ON CONFLICT (company_id, module) DO NOTHING`,
      [companyId, s.module, s.name, s.prefix, s.padding],
    );
  }
}

/** What the next number of a series will be, without using it up (e.g. "FA-0005"). */
export async function previewNumber(companyId: string, series: keyof typeof FA_SEQUENCES): Promise<string> {
  const s = FA_SEQUENCES[series];
  const { rows } = await pool.query<{ prefix: string | null; current_value: number; padding: number }>(
    `SELECT prefix, current_value, padding FROM sequences WHERE company_id = $1 AND module = $2`,
    [companyId, s.module],
  );
  const r = rows[0] ?? { prefix: s.prefix, current_value: 0, padding: s.padding };
  return `${r.prefix ?? ""}${String(Number(r.current_value) + 1).padStart(Math.max(0, Number(r.padding) || 0), "0")}`;
}

export async function addHistory(
  client: PoolClient,
  actor: FaActor,
  assetId: string,
  event: {
    type: "CREATED" | "UPDATED" | "TRANSFERRED" | "DEPRECIATED" | "DEPRECIATION_REVERSED" | "DISPOSED" | "DISPOSAL_CANCELLED" | "REVALUED";
    date?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    description: string;
    details?: unknown;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO fa_asset_history
       (company_id, asset_id, event_type, event_date, reference_type, reference_id, description, details, created_by, created_by_name)
     VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), $5, $6, $7, $8, $9, $10)`,
    [
      actor.companyId,
      assetId,
      event.type,
      event.date ?? null,
      event.referenceType ?? null,
      event.referenceId ?? null,
      event.description,
      event.details === undefined ? null : JSON.stringify(event.details),
      actor.userId,
      actor.userName,
    ],
  );
}

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

/** "2027-01" or any date in the month → first and last day of that month. */
export function monthBounds(value: string): { start: string; end: string } {
  const m = /^(\d{4})-(\d{2})/.exec(value || "");
  if (!m) throw new FixedAssetError("Choose a valid period (month).", 422);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const mm = String(mo).padStart(2, "0");
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** First day of the month after `date` (YYYY-MM-DD). */
export function nextMonthStart(date: string): string {
  const [y, m] = date.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

/* ------------------------------------------------------------------ */
/* Depreciation maths                                                  */
/* ------------------------------------------------------------------ */

export {
  derivedReducingRate,
  firstDepreciationDate,
  monthIndex,
  monthlyDepreciation,
  periodIndex,
  reducingRate,
  type DepreciationBasis,
  type FaFirstMonthRule,
} from "@/lib/fixed-assets/depreciation";

/**
 * Reducing balance (see lib/fixed-assets/depreciation.ts): a LEFT JOIN LATERAL on asset `a`
 * giving the book value the current depreciation year's charge is worked from —
 * `ry.year_open_nbv` and `ry.year_open_period` — for the month starting at the SQL date
 * expression `period`. That is the first posted month of the depreciation year (12 months
 * from the first depreciation month) before `period`, after any revaluation. No row: the
 * month charged opens the year.
 */
export function rbYearJoin(period: string): string {
  const monthNo = (d: string) => `(EXTRACT(YEAR FROM ${d})::int * 12 + EXTRACT(MONTH FROM ${d})::int)`;
  const diff = `GREATEST(${monthNo(period)} - ${monthNo("a.depreciation_start_date")}, 0)`;
  const yearStart = `(date_trunc('month', a.depreciation_start_date) + make_interval(months => (${diff} / 12) * 12))::date`;
  return `
    LEFT JOIN LATERAL (
      SELECT ye.opening_nbv::float8 AS year_open_nbv, ye.period_start::text AS year_open_period
        FROM fa_depreciation_entries ye
       WHERE ye.company_id = a.company_id AND ye.asset_id = a.id AND ye.status = 'POSTED'
         AND ye.period_start >= ${yearStart} AND ye.period_start < ${period}
         AND (a.last_revaluation_date IS NULL OR ye.period_start > a.last_revaluation_date)
       ORDER BY ye.period_start
       LIMIT 1
    ) ry ON a.depreciation_method = 'REDUCING_BALANCE'`;
}
