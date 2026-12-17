// app/api/energy/site/dashboard/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/energy/site/dashboard?from=yyyy-MM-dd&to=yyyy-MM-dd
 *
 * Energy Sites dashboard (same layout as the Items dashboard):
 *   - KPIs: total / active sites (vs. start of period), approved grid capacity,
 *     payments outstanding and overdue
 *   - sites by BESS function, monthly payments due vs. paid
 *   - recent sites, services coming due
 */

const isDate = (value: string | null): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));

const toNumber = (value: unknown) => Number(value) || 0;

async function safe<T>(label: string, run: () => Promise<T>, fallback: T) {
  try {
    return await run();
  } catch (error) {
    console.error(`Energy sites dashboard [${label}] failed:`, error);
    return fallback;
  }
}

const pctChange = (current: number, previous: number): number | null => {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
};

/** Connection size in kWh (sites use kWh; older MW / MVA records count as 1,000). */
const KW = (col: string) =>
  `COALESCE(${col}, 0) * CASE WHEN UPPER(COALESCE(s.connection_unit::text, '')) LIKE 'M%' THEN 1000 ELSE 1 END`;

export async function GET(req: NextRequest) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = req.nextUrl.searchParams;
  const from = q.get("from");
  const to = q.get("to");
  if (!isDate(from) || !isDate(to)) {
    return NextResponse.json({ error: "Choose a valid period." }, { status: 400 });
  }

  const [counts, capacity, payments, currency, functions, monthly, recent, services] = await Promise.all([
    safe(
      "counts",
      async () => {
        const r = await pool.query(
          `SELECT
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status = 1)::int AS active,
             COUNT(*) FILTER (WHERE created_at::date < $2::date)::int AS total_before,
             COUNT(*) FILTER (WHERE status = 1 AND created_at::date < $2::date)::int AS active_before,
             COUNT(*) FILTER (WHERE created_at::date BETWEEN $2::date AND $3::date)::int AS new_in_period
           FROM energy_sites
           WHERE company_id = $1`,
          [companyId, from, to],
        );
        return r.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    ),
    safe(
      "capacity",
      async () => {
        const r = await pool.query(
          `SELECT
             SUM(${KW("s.connection_size_approved")}) AS approved_kw,
             SUM(${KW("s.connection_size")}) AS requested_kw,
             SUM(COALESCE(s.bess_capacity_kw, 0)) AS bess_kw,
             (SELECT COUNT(*)::int FROM energy_site_bess_units b WHERE b.company_id = $1) AS bess_units,
             (SELECT COUNT(*)::int FROM energy_site_meters m WHERE m.company_id = $1) AS meters
           FROM energy_sites s
           WHERE s.company_id = $1 AND s.status = 1`,
          [companyId],
        );
        return r.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    ),
    safe(
      "payments",
      async () => {
        const r = await pool.query(
          `SELECT
             SUM(GREATEST(COALESCE(p.amount, 0) - COALESCE(p.paid_amount, 0), 0)) AS outstanding,
             SUM(GREATEST(COALESCE(p.amount, 0) - COALESCE(p.paid_amount, 0), 0))
               FILTER (WHERE p.due_date < CURRENT_DATE) AS overdue,
             COUNT(*) FILTER (WHERE p.due_date < CURRENT_DATE
               AND COALESCE(p.amount, 0) - COALESCE(p.paid_amount, 0) > 0.004)::int AS overdue_count
           FROM energy_site_payments p
           JOIN energy_sites s ON s.id = p.site_id AND s.company_id = p.company_id
           WHERE p.company_id = $1`,
          [companyId],
        );
        return r.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    ),
    safe(
      "currency",
      async () => {
        const r = await pool.query(
          `SELECT c.code
             FROM company_currencies cc
             JOIN currencies c ON c.id = cc.currency_id
            WHERE cc.company_id = $1 AND cc.is_base = true
            LIMIT 1`,
          [companyId],
        );
        return String(r.rows[0]?.code || "GBP");
      },
      "GBP",
    ),
    safe(
      "functions",
      async () => {
        const r = await pool.query(
          `SELECT COALESCE(NULLIF(TRIM(bess_function::text), ''), 'OTHER') AS name, COUNT(*)::int AS value
             FROM energy_sites
            WHERE company_id = $1 AND status = 1
            GROUP BY 1
            ORDER BY 2 DESC`,
          [companyId],
        );
        return r.rows.map((row) => ({ name: String(row.name), value: toNumber(row.value) }));
      },
      [] as { name: string; value: number }[],
    ),
    safe(
      "monthly",
      async () => {
        const r = await pool.query(
          `WITH months AS (
             SELECT to_char(m, 'YYYY-MM') AS month
               FROM generate_series(date_trunc('month', $2::date), date_trunc('month', $3::date), interval '1 month') m
           ),
           due AS (
             SELECT to_char(p.due_date, 'YYYY-MM') AS month, SUM(COALESCE(p.amount, 0)) AS amount
               FROM energy_site_payments p
              WHERE p.company_id = $1 AND p.due_date BETWEEN $2::date AND $3::date
              GROUP BY 1
           ),
           paid AS (
             SELECT to_char(p.paid_date, 'YYYY-MM') AS month, SUM(COALESCE(p.paid_amount, 0)) AS amount
               FROM energy_site_payments p
              WHERE p.company_id = $1 AND p.paid_date BETWEEN $2::date AND $3::date
              GROUP BY 1
           )
           SELECT months.month, COALESCE(due.amount, 0) AS due, COALESCE(paid.amount, 0) AS paid
             FROM months
             LEFT JOIN due ON due.month = months.month
             LEFT JOIN paid ON paid.month = months.month
            ORDER BY months.month`,
          [companyId, from, to],
        );
        return r.rows.map((row) => ({ month: String(row.month), due: toNumber(row.due), paid: toNumber(row.paid) }));
      },
      [] as { month: string; due: number; paid: number }[],
    ),
    safe(
      "recent",
      async () => {
        const r = await pool.query(
          `SELECT s.id, s.site_no, (to_jsonb(s)->>'site_name') AS site_name,
                  s.distributor_network_operator AS dno, s.status, s.created_at,
                  (SELECT m.mpan_no FROM energy_site_meters m
                    WHERE m.company_id = s.company_id AND m.site_id = s.id
                    ORDER BY m.position LIMIT 1) AS mpan_no
             FROM energy_sites s
            WHERE s.company_id = $1
            ORDER BY s.created_at DESC NULLS LAST
            LIMIT 6`,
          [companyId],
        );
        return r.rows.map((row) => ({
          id: String(row.id),
          siteNo: row.site_no ? String(row.site_no) : null,
          siteName: row.site_name ? String(row.site_name) : null,
          dno: row.dno ? String(row.dno) : null,
          mpan: row.mpan_no ? String(row.mpan_no) : null,
          active: Number(row.status) === 1,
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
        }));
      },
      [] as { id: string; siteNo: string | null; dno: string | null; mpan: string | null; active: boolean; createdAt: string | null }[],
    ),
    safe(
      "services",
      async () => {
        // Each active site's latest service record, and when the next one is due
        const r = await pool.query(
          `SELECT * FROM (
             SELECT DISTINCT ON (s.id)
                    s.id, s.site_no, sv.service_type, sv.service_date, sv.next_service_date,
                    (sv.next_service_date::date - CURRENT_DATE) AS days_left
               FROM energy_sites s
               JOIN energy_site_services sv ON sv.site_id = s.id AND sv.company_id = s.company_id
              WHERE s.company_id = $1 AND s.status = 1
              ORDER BY s.id, sv.service_date DESC NULLS LAST
           ) latest
           WHERE latest.next_service_date IS NOT NULL
             AND latest.next_service_date::date <= CURRENT_DATE + 60
           ORDER BY latest.next_service_date ASC
           LIMIT 6`,
          [companyId],
        );
        return r.rows.map((row) => ({
          id: String(row.id),
          siteNo: row.site_no ? String(row.site_no) : null,
          serviceType: row.service_type ? String(row.service_type) : null,
          lastService: row.service_date ? new Date(row.service_date).toISOString() : null,
          nextService: row.next_service_date ? new Date(row.next_service_date).toISOString() : null,
          daysLeft: toNumber(row.days_left),
        }));
      },
      [] as { id: string; siteNo: string | null; serviceType: string | null; lastService: string | null; nextService: string | null; daysLeft: number }[],
    ),
  ]);

  const total = toNumber(counts.total);
  const active = toNumber(counts.active);

  return NextResponse.json(
    {
      currencyCode: currency,
      kpis: {
        total,
        totalChange: pctChange(total, toNumber(counts.total_before)),
        active,
        activeChange: pctChange(active, toNumber(counts.active_before)),
        inactive: total - active,
        newInPeriod: toNumber(counts.new_in_period),
        approvedKw: toNumber(capacity.approved_kw),
        requestedKw: toNumber(capacity.requested_kw),
        bessKw: toNumber(capacity.bess_kw),
        bessUnits: toNumber(capacity.bess_units),
        meters: toNumber(capacity.meters),
        outstanding: toNumber(payments.outstanding),
        overdue: toNumber(payments.overdue),
        overdueCount: toNumber(payments.overdue_count),
      },
      functions,
      payments: monthly,
      recentSites: recent,
      servicesDue: services,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
