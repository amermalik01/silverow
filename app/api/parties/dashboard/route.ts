// app/api/parties/dashboard/route.ts

import { NextRequest, NextResponse } from "next/server";
import { partyAccess, partyDenied, type PartyRole } from "@/lib/services/parties/party-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/parties/dashboard?role=is_customer&from=yyyy-MM-dd&to=yyyy-MM-dd
 *
 * Dashboard for the shared parties listing (CRM / Customer / SRM / Supplier):
 *   - KPIs: total + active parties, orders and sales (or purchases) in the
 *     period, each compared with the previous period of the same length
 *   - sales by segment, monthly sales, recent parties, recent activity
 *
 * Sales come from the party ledger (invoices minus credit notes, LCY).
 * CRM / Customer use sales orders + customer ledger; SRM / Supplier use
 * purchase orders + vendor ledger.
 */

const ROLE_FLAGS = new Set([
  "is_crm_lead",
  "is_srm_vendor",
  "is_customer",
  "is_supplier",
]);

const CODE_COLUMN: Record<string, string> = {
  is_crm_lead: "crm_code",
  is_srm_vendor: "srm_code",
  is_customer: "customer_code",
  is_supplier: "supplier_code",
};

const isDate = (value: string | null): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));

const ymd = (date: Date) => date.toISOString().slice(0, 10);

const toNumber = (value: unknown) => Number(value) || 0;

/** Runs one dashboard section; a failure is logged and replaced by `fallback`. */
async function safe<T>(label: string, run: () => Promise<T>, fallback: T) {
  try {
    return await run();
  } catch (error) {
    console.error(`Party dashboard [${label}] failed:`, error);
    return fallback;
  }
}

const pctChange = (current: number, previous: number): number | null => {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
};

export async function GET(req: NextRequest) {
  try {
    const access = await partyAccess();
    if (access instanceof NextResponse) return access;
    const companyId = access.companyId;

    const search = req.nextUrl.searchParams;
    const role = search.get("role") || "is_customer";
    if (!ROLE_FLAGS.has(role)) {
      return NextResponse.json({ error: "Invalid role." }, { status: 400 });
    }
    // The dashboard of an area needs View on it
    if (!access.can(role as PartyRole, "view")) return partyDenied("view", [role as PartyRole]);

    /* Period (default: this month to date) and the previous period */
    const today = new Date();
    const fromParam = search.get("from");
    const toParam = search.get("to");
    const from = isDate(fromParam)
      ? fromParam
      : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
    const to = isDate(toParam) ? toParam : ymd(today);

    const fromDate = new Date(`${from}T00:00:00Z`);
    const toDate = new Date(`${to}T00:00:00Z`);
    const days = Math.max(
      1,
      Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1,
    );
    const prevTo = ymd(new Date(fromDate.getTime() - 86_400_000));
    const prevFrom = ymd(new Date(fromDate.getTime() - days * 86_400_000));

    const isPurchase = role === "is_supplier" || role === "is_srm_vendor";
    const ledgerTable = isPurchase ? "vendor_ledger_entries" : "customer_ledger_entries";
    const ledgerPartyColumn = isPurchase ? "vendor_id" : "customer_id";
    const orderTable = isPurchase ? "purchase_orders" : "sales_orders";
    const orderPartyColumn = isPurchase ? "supplier_id" : "customer_id";
    const codeColumn = CODE_COLUMN[role];

    /* Signed LCY amount of a ledger entry: invoices +, credit notes - */
    const lcy = `COALESCE(NULLIF(to_jsonb(e)->>'original_amount_lcy', '')::numeric, e.original_amount_fcy, 0)`;
    const signedAmount = `(
      CASE
        WHEN UPPER(e.document_type) LIKE '%INVOICE%' THEN ABS(${lcy})
        WHEN UPPER(e.document_type) LIKE '%CREDIT_MEMO%'
          OR UPPER(e.document_type) LIKE '%CREDIT_NOTE%'
          OR UPPER(e.document_type) LIKE '%DEBIT_NOTE%' THEN -ABS(${lcy})
        ELSE 0
      END
    )`;

    const partyJoin = `JOIN parties p ON p.id = e.${ledgerPartyColumn} AND p.${role} = TRUE`;

    /* ---------- Base currency ---------- */
    const currencyCode = await safe(
      "currency",
      async () => {
        const res = await pool.query<{ code: string }>(
          `
          SELECT c.code
          FROM company_currencies cc
          JOIN currencies c ON c.id = cc.currency_id
          WHERE cc.company_id = $1
          ORDER BY (to_jsonb(cc)->>'is_base')::boolean DESC NULLS LAST
          LIMIT 1
          `,
          [companyId],
        );
        return res.rows[0]?.code || "GBP";
      },
      "GBP",
    );

    /* ---------- Party counts ---------- */
    const counts = await safe(
      "counts",
      async () => {
        const res = await pool.query(
          `
          SELECT
            COUNT(*) FILTER (WHERE p.created_at::date <= $3::date) AS total,
            COUNT(*) FILTER (WHERE p.created_at::date < $2::date) AS total_at_start,
            COUNT(*) FILTER (
              WHERE p.created_at::date <= $3::date
                AND LOWER(COALESCE(p.status::text, 'active')) = 'active'
            ) AS active,
            COUNT(*) FILTER (
              WHERE p.created_at::date < $2::date
                AND LOWER(COALESCE(p.status::text, 'active')) = 'active'
            ) AS active_at_start,
            COUNT(*) FILTER (
              WHERE p.created_at::date BETWEEN $2::date AND $3::date
            ) AS new_in_period
          FROM parties p
          WHERE p.company_id = $1
            AND p.${role} = TRUE
          `,
          [companyId, from, to],
        );
        return res.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    );

    /* ---------- Orders ---------- */
    const orders = await safe(
      "orders",
      async () => {
        const res = await pool.query(
          `
          SELECT
            COUNT(*) FILTER (WHERE o.order_date::date BETWEEN $2::date AND $3::date) AS current,
            COUNT(*) FILTER (WHERE o.order_date::date BETWEEN $4::date AND $5::date) AS previous
          FROM ${orderTable} o
          JOIN parties p ON p.id = o.${orderPartyColumn} AND p.${role} = TRUE
          WHERE o.company_id = $1
            AND LOWER(COALESCE(o.status::text, '')) NOT IN ('cancelled', 'canceled')
          `,
          [companyId, from, to, prevFrom, prevTo],
        );
        return res.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    );

    /* ---------- Sales (ledger) ---------- */
    const sales = await safe(
      "sales",
      async () => {
        const res = await pool.query(
          `
          SELECT
            COALESCE(SUM(${signedAmount}) FILTER (
              WHERE e.posting_date::date BETWEEN $2::date AND $3::date
            ), 0) AS current,
            COALESCE(SUM(${signedAmount}) FILTER (
              WHERE e.posting_date::date BETWEEN $4::date AND $5::date
            ), 0) AS previous
          FROM ${ledgerTable} e
          ${partyJoin}
          WHERE e.company_id = $1
          `,
          [companyId, from, to, prevFrom, prevTo],
        );
        return res.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    );

    /* ---------- Sales trend ----------
       Short periods (<= 62 days, e.g. "This Month") are shown per day,
       longer ones per month (max 24 months). */
    const granularity: "day" | "month" = days <= 62 ? "day" : "month";
    const seriesSql =
      granularity === "day"
        ? {
            start: `$2::date`,
            end: `$3::date`,
            step: `interval '1 day'`,
            trunc: `date_trunc('day', e.posting_date)::date`,
            format: `'YYYY-MM-DD'`,
          }
        : {
            start: `GREATEST(date_trunc('month', $2::date), date_trunc('month', $3::date) - interval '23 months')`,
            end: `date_trunc('month', $3::date)`,
            step: `interval '1 month'`,
            trunc: `date_trunc('month', e.posting_date)::date`,
            format: `'YYYY-MM'`,
          };

    const monthly = await safe(
      "monthly",
      async () => {
        const res = await pool.query<{ month: string; amount: string }>(
          `
          WITH months AS (
            SELECT generate_series(
              ${seriesSql.start},
              ${seriesSql.end},
              ${seriesSql.step}
            )::date AS m
          ),
          amounts AS (
            SELECT ${seriesSql.trunc} AS m, SUM(${signedAmount}) AS amount
            FROM ${ledgerTable} e
            ${partyJoin}
            WHERE e.company_id = $1
              AND e.posting_date::date BETWEEN $2::date AND $3::date
            GROUP BY 1
          )
          SELECT to_char(months.m, ${seriesSql.format}) AS month, COALESCE(amounts.amount, 0) AS amount
          FROM months
          LEFT JOIN amounts ON amounts.m = months.m
          ORDER BY months.m
          `,
          [companyId, from, to],
        );
        return res.rows.map((r) => ({ month: r.month, amount: toNumber(r.amount) }));
      },
      [] as { month: string; amount: number }[],
    );

    /* ---------- Credit notes (customers) / debit notes (suppliers) ---------- */
    const creditDocCondition = isPurchase
      ? `(UPPER(e.document_type) LIKE '%DEBIT_NOTE%' OR UPPER(e.document_type) LIKE '%CREDIT_MEMO%')`
      : `(UPPER(e.document_type) LIKE '%CREDIT_MEMO%' OR UPPER(e.document_type) LIKE '%CREDIT_NOTE%')`;

    const creditNotes = await safe(
      "creditNotes",
      async () => {
        const res = await pool.query(
          `
          SELECT
            COUNT(*) FILTER (WHERE e.posting_date::date BETWEEN $2::date AND $3::date) AS current,
            COUNT(*) FILTER (WHERE e.posting_date::date BETWEEN $4::date AND $5::date) AS previous,
            COALESCE(SUM(ABS(${lcy})) FILTER (
              WHERE e.posting_date::date BETWEEN $2::date AND $3::date
            ), 0) AS amount
          FROM ${ledgerTable} e
          ${partyJoin}
          WHERE e.company_id = $1
            AND ${creditDocCondition}
          `,
          [companyId, from, to, prevFrom, prevTo],
        );
        return res.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    );

    /* ---------- Sales by segment (falls back to party count) ---------- */
    const segments = await safe(
      "segments",
      async () => {
        const bySales = await pool.query<{ name: string; value: string }>(
          `
          SELECT COALESCE(s.name, 'Unassigned') AS name, SUM(${signedAmount}) AS value
          FROM ${ledgerTable} e
          ${partyJoin}
          LEFT JOIN segments s ON s.id = p.segment_id
          WHERE e.company_id = $1
            AND e.posting_date::date BETWEEN $2::date AND $3::date
          GROUP BY 1
          HAVING SUM(${signedAmount}) > 0
          ORDER BY 2 DESC
          `,
          [companyId, from, to],
        );

        if (bySales.rows.length > 0) {
          return {
            basis: "sales" as const,
            rows: bySales.rows.map((r) => ({ name: r.name, value: toNumber(r.value) })),
          };
        }

        const byCount = await pool.query<{ name: string; value: string }>(
          `
          SELECT COALESCE(s.name, 'Unassigned') AS name, COUNT(*) AS value
          FROM parties p
          LEFT JOIN segments s ON s.id = p.segment_id
          WHERE p.company_id = $1
            AND p.${role} = TRUE
          GROUP BY 1
          ORDER BY 2 DESC
          `,
          [companyId],
        );
        return {
          basis: "count" as const,
          rows: byCount.rows.map((r) => ({ name: r.name, value: toNumber(r.value) })),
        };
      },
      { basis: "count" as const, rows: [] as { name: string; value: number }[] },
    );

    /* ---------- Recent parties ---------- */
    const recentParties = await safe(
      "recentParties",
      async () => {
        const res = await pool.query(
          `
          SELECT
            p.id,
            p.name,
            p.${codeColumn} AS code,
            p.status,
            p.created_at,
            s.name AS segment
          FROM parties p
          LEFT JOIN segments s ON s.id = p.segment_id
          WHERE p.company_id = $1
            AND p.${role} = TRUE
          ORDER BY p.created_at DESC
          LIMIT 5
          `,
          [companyId],
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          name: String(r.name ?? ""),
          code: r.code ? String(r.code) : null,
          status: r.status ? String(r.status) : "active",
          segment: r.segment ? String(r.segment) : null,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }));
      },
      [] as {
        id: string;
        name: string;
        code: string | null;
        status: string;
        segment: string | null;
        createdAt: string | null;
      }[],
    );

    /* ---------- Recent activity (ledger, orders, new parties) ---------- */
    type Activity = {
      kind: "invoice" | "payment" | "credit" | "order" | "new_party" | "other";
      title: string;
      partyId: string | null;
      partyName: string;
      amount: number | null;
      at: string;
      documentId?: string | null;
    };

    const ledgerActivity = await safe(
      "ledgerActivity",
      async () => {
        const res = await pool.query(
          `
          SELECT
            e.document_type,
            to_jsonb(e)->>'document_no' AS document_no,
            ABS(${lcy}) AS amount,
            COALESCE(e.created_at, e.posting_date::timestamp) AS at,
            p.id AS party_id,
            p.name AS party_name
          FROM ${ledgerTable} e
          ${partyJoin}
          WHERE e.company_id = $1
          ORDER BY e.posting_date DESC, e.created_at DESC
          LIMIT 6
          `,
          [companyId],
        );
        return res.rows.map((r): Activity => {
          const type = String(r.document_type || "").toUpperCase();
          const kind: Activity["kind"] = type.includes("PAYMENT")
            ? "payment"
            : type.includes("CREDIT") || type.includes("DEBIT_NOTE")
              ? "credit"
              : type.includes("INVOICE")
                ? "invoice"
                : "other";
          const label = type
            .replace(/_/g, " ")
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase());
          return {
            kind,
            title: `${label}${r.document_no ? ` ${r.document_no}` : ""}`.trim(),
            partyId: r.party_id ? String(r.party_id) : null,
            partyName: String(r.party_name ?? ""),
            amount: toNumber(r.amount),
            at: new Date(r.at).toISOString(),
          };
        });
      },
      [] as Activity[],
    );

    const orderActivity = await safe(
      "orderActivity",
      async () => {
        const res = await pool.query(
          `
          SELECT
            o.id,
            COALESCE(
              to_jsonb(o)->>'order_no',
              to_jsonb(o)->>'document_no',
              to_jsonb(o)->>'order_number',
              to_jsonb(o)->>'po_number'
            ) AS order_no,
            COALESCE(
              NULLIF(to_jsonb(o)->>'total_amount', '')::numeric,
              NULLIF(to_jsonb(o)->>'grand_total', '')::numeric,
              NULLIF(to_jsonb(o)->>'total', '')::numeric
            ) AS amount,
            COALESCE(o.created_at, o.order_date::timestamp) AS at,
            p.id AS party_id,
            p.name AS party_name
          FROM ${orderTable} o
          JOIN parties p ON p.id = o.${orderPartyColumn} AND p.${role} = TRUE
          WHERE o.company_id = $1
          ORDER BY o.created_at DESC NULLS LAST
          LIMIT 6
          `,
          [companyId],
        );
        return res.rows.map(
          (r): Activity => ({
            kind: "order",
            title: `${isPurchase ? "Purchase Order" : "Sales Order"}${r.order_no ? ` ${r.order_no}` : ""}`,
            partyId: r.party_id ? String(r.party_id) : null,
            partyName: String(r.party_name ?? ""),
            amount: r.amount != null ? toNumber(r.amount) : null,
            at: new Date(r.at).toISOString(),
            documentId: String(r.id),
          }),
        );
      },
      [] as Activity[],
    );

    const partyActivity: Activity[] = recentParties
      .filter((p) => p.createdAt)
      .map((p) => ({
        kind: "new_party",
        title: "New record added",
        partyId: p.id,
        partyName: p.name,
        amount: null,
        at: p.createdAt as string,
      }));

    const recentActivity = [...ledgerActivity, ...orderActivity, ...partyActivity]
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 6);

    /* ---------- Response ---------- */
    const total = toNumber(counts.total);
    const active = toNumber(counts.active);
    const ordersCurrent = toNumber(orders.current);
    const salesCurrent = toNumber(sales.current);
    const creditNotesCurrent = toNumber(creditNotes.current);

    return NextResponse.json(
      {
        period: { from, to, prevFrom, prevTo },
        currencyCode,
        isPurchase,
        kpis: {
          total,
          totalChange: pctChange(total, toNumber(counts.total_at_start)),
          active,
          activeChange: pctChange(active, toNumber(counts.active_at_start)),
          newInPeriod: toNumber(counts.new_in_period),
          orders: ordersCurrent,
          ordersChange: pctChange(ordersCurrent, toNumber(orders.previous)),
          sales: salesCurrent,
          salesChange: pctChange(salesCurrent, toNumber(sales.previous)),
          creditNotes: creditNotesCurrent,
          creditNotesChange: pctChange(
            creditNotesCurrent,
            toNumber(creditNotes.previous),
          ),
          creditNotesAmount: toNumber(creditNotes.amount),
        },
        granularity,
        monthly,
        segments,
        recentParties,
        recentActivity,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Party dashboard API error:", error);
    return NextResponse.json(
      { error: "Failed to load dashboard." },
      { status: 500 },
    );
  }
}
