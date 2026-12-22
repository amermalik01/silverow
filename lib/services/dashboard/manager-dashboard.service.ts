// lib/services/dashboard/manager-dashboard.service.ts
//
// Sales Manager and Purchase Manager dashboards (home page tabs).
// All amounts are net of VAT, in the company's base currency (document amount × exchange rate).
//
// Sales  = posted sales invoices (posted sales orders, plus older sales_invoices documents)
//          minus posted credit notes.
// Purchases = posted purchase invoices (invoiced purchase orders) minus posted debit notes.
//
// Every block is loaded on its own: if one query fails the rest of the dashboard still shows.

import { pool } from "@/lib/db";

/* ------------------------------------------------------------------ dates */

export type MonthWindow = {
  month: string; // YYYY-MM
  label: string; // "Dec 2026"
  prevLabel: string; // "Nov"
  monthStart: string;
  monthEnd: string;
  prevStart: string;
  prevEnd: string;
  yearStart: string;
  lyYearStart: string;
  lyMonthEnd: string;
  last12Start: string;
  trend: { key: string; label: string; start: string; end: string; lyStart: string; lyEnd: string }[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};

/** "YYYY-MM" (default: this month) → the date ranges used by both dashboards. */
export function monthWindow(month?: string | null): MonthWindow {
  const now = new Date();
  const m = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  let y = m ? Number(m[1]) : now.getFullYear();
  let mo = m ? Number(m[2]) - 1 : now.getMonth();
  if (mo < 0 || mo > 11 || y < 2000 || y > 2100) {
    y = now.getFullYear();
    mo = now.getMonth();
  }
  const trend = [];
  for (let i = 4; i >= 0; i--) {
    const d = new Date(Date.UTC(y, mo - i, 1));
    const ty = d.getUTCFullYear();
    const tm = d.getUTCMonth();
    trend.push({
      key: `${ty}-${pad(tm + 1)}`,
      label: MONTHS[tm],
      start: ymd(ty, tm, 1),
      end: ymd(ty, tm + 1, 0),
      lyStart: ymd(ty - 1, tm, 1),
      lyEnd: ymd(ty - 1, tm + 1, 0),
    });
  }
  return {
    month: `${y}-${pad(mo + 1)}`,
    label: `${MONTHS[mo]} ${y}`,
    prevLabel: MONTHS[(mo + 11) % 12],
    monthStart: ymd(y, mo, 1),
    monthEnd: ymd(y, mo + 1, 0),
    prevStart: ymd(y, mo - 1, 1),
    prevEnd: ymd(y, mo, 0),
    yearStart: ymd(y, 0, 1),
    lyYearStart: ymd(y - 1, 0, 1),
    lyMonthEnd: ymd(y - 1, mo + 1, 0),
    last12Start: ymd(y, mo - 11, 1),
    trend,
  };
}

/* ------------------------------------------------------------------ helpers */

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const pctChange = (current: number, previous: number): number | null => {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
};

async function safe<T>(label: string, run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    console.error(`Manager dashboard [${label}] failed:`, error);
    return fallback;
  }
}

export type Slice = { label: string; value: number; pct: number };

/** Top `n` rows plus "Others", with percentages of the total. */
function slices(rows: { label: string; value: number }[], n = 4): { total: number; slices: Slice[] } {
  const positive = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const total = r2(positive.reduce((s, r) => s + r.value, 0));
  if (!total) return { total: 0, slices: [] };
  const top = positive.slice(0, n);
  const others = r2(positive.slice(n).reduce((s, r) => s + r.value, 0));
  const list = [...top.map((r) => ({ label: r.label, value: r2(r.value) })), ...(others > 0 ? [{ label: "Others", value: others }] : [])];
  return { total, slices: list.map((s) => ({ ...s, pct: Math.round((s.value / total) * 1000) / 10 })) };
}

async function baseCurrency(companyId: string): Promise<string> {
  return safe(
    "currency",
    async () => {
      const r = await pool.query<{ code: string }>(
        `SELECT c.code FROM company_currencies cc JOIN currencies c ON c.id = cc.currency_id
          WHERE cc.company_id = $1 ORDER BY (to_jsonb(cc)->>'is_base')::boolean DESC NULLS LAST LIMIT 1`,
        [companyId],
      );
      return r.rows[0]?.code || "GBP";
    },
    "GBP",
  );
}

const RATE = (alias: string) => `COALESCE(NULLIF(${alias}.exchange_rate, 0), 1)`;

/* ------------------------------------------------------------------ sales */

/** Posted sales documents: id, party_id, d (posting date), amount (base, signed), is_invoice. */
const SALES_DOCS = `
  sales_docs AS (
    SELECT so.id, so.customer_id AS party_id,
           COALESCE(so.posting_date, so.posted_at::date, so.order_date)::date AS d,
           COALESCE(l.net, so.subtotal, 0) * ${RATE("so")} AS amount, 1 AS is_invoice
      FROM sales_orders so
      LEFT JOIN LATERAL (
        SELECT SUM(COALESCE(ol.net_amount, COALESCE(ol.quantity, 0) * COALESCE(ol.unit_price, 0) - COALESCE(ol.discount_amount, 0))) AS net
          FROM sales_order_lines ol
         WHERE ol.sales_order_id = so.id AND COALESCE(ol.is_deleted, false) = false
      ) l ON true
     WHERE so.company_id = $1 AND so.is_posted = true
    UNION ALL
    SELECT si.id, si.customer_id, si.invoice_date::date, COALESCE(si.subtotal, 0) * ${RATE("si")}, 1
      FROM sales_invoices si
      LEFT JOIN sales_orders so2 ON so2.id = NULLIF(to_jsonb(si)->>'sales_order_id', '')::uuid
     WHERE si.company_id = $1 AND si.is_posted = true
       AND NOT (COALESCE(so2.is_posted, false) AND NULLIF(so2.sales_invoice_no, '') IS NOT NULL)
    UNION ALL
    SELECT cn.id, cn.customer_id, COALESCE(cn.posting_date, cn.posted_at::date)::date, -COALESCE(cn.subtotal, 0) * ${RATE("cn")}, 0
      FROM credit_notes cn
     WHERE cn.company_id = $1 AND cn.is_posted = true
  )`;

export async function salesDashboard(companyId: string, w: MonthWindow) {
  const [currencyCode, kpis, trend, products, groups, topCustomers] = await Promise.all([
    baseCurrency(companyId),

    safe(
      "sales kpis",
      async () => {
        const r = await pool.query(
          `WITH ${SALES_DOCS}
           SELECT
             COALESCE(SUM(amount) FILTER (WHERE d BETWEEN $2::date AND $3::date), 0) AS month_sales,
             COALESCE(SUM(amount) FILTER (WHERE d BETWEEN $4::date AND $5::date), 0) AS prev_sales,
             COALESCE(SUM(amount) FILTER (WHERE d BETWEEN $6::date AND $3::date), 0) AS ytd_sales,
             COUNT(DISTINCT party_id) FILTER (WHERE is_invoice = 1 AND d BETWEEN $7::date AND $3::date) AS active_customers
           FROM sales_docs`,
          [companyId, w.monthStart, w.monthEnd, w.prevStart, w.prevEnd, w.yearStart, w.last12Start],
        );
        const o = await pool.query(
          `SELECT COUNT(*) FILTER (WHERE order_date BETWEEN $2::date AND $3::date) AS month_orders,
                  COUNT(*) FILTER (WHERE order_date BETWEEN $4::date AND $5::date) AS prev_orders
             FROM sales_orders
            WHERE company_id = $1 AND COALESCE(status::text, '') NOT ILIKE 'cancel%'`,
          [companyId, w.monthStart, w.monthEnd, w.prevStart, w.prevEnd],
        );
        const c = await pool.query(
          `SELECT COUNT(*) FILTER (WHERE created_at::date BETWEEN $2::date AND $3::date) AS ytd_new,
                  COUNT(*) FILTER (WHERE created_at::date BETWEEN $4::date AND $3::date) AS month_new
             FROM parties
            WHERE company_id = $1 AND is_customer = true`,
          [companyId, w.yearStart, w.monthEnd, w.monthStart],
        );
        const k = r.rows[0] ?? {};
        const ord = o.rows[0] ?? {};
        return {
          sales: r2(num(k.month_sales)),
          salesChange: pctChange(num(k.month_sales), num(k.prev_sales)),
          ytdSales: r2(num(k.ytd_sales)),
          orders: num(ord.month_orders),
          ordersChange: pctChange(num(ord.month_orders), num(ord.prev_orders)),
          activeCustomers: num(k.active_customers),
          newCustomers: num(c.rows[0]?.ytd_new),
          newCustomersMonth: num(c.rows[0]?.month_new),
        };
      },
      { sales: 0, salesChange: null, ytdSales: 0, orders: 0, ordersChange: null, activeCustomers: 0, newCustomers: 0, newCustomersMonth: 0 },
    ),

    safe(
      "sales trend",
      async () => {
        const r = await pool.query<{ m: string; amount: string }>(
          `WITH ${SALES_DOCS}
           SELECT to_char(d, 'YYYY-MM') AS m, SUM(amount) AS amount
             FROM sales_docs
            WHERE d BETWEEN $2::date AND $3::date
            GROUP BY 1`,
          [companyId, w.trend[0].lyStart, w.monthEnd],
        );
        const by = new Map(r.rows.map((x) => [x.m, num(x.amount)]));
        return w.trend.map((t) => ({
          label: t.label,
          current: r2(by.get(t.key) ?? 0),
          previous: r2(by.get(`${Number(t.key.slice(0, 4)) - 1}${t.key.slice(4)}`) ?? 0),
        }));
      },
      w.trend.map((t) => ({ label: t.label, current: 0, previous: 0 })),
    ),

    safe(
      "sales by product",
      async () => {
        const r = await pool.query<{ label: string; value: string }>(
          `WITH lines AS (
             SELECT ol.item_id,
                    COALESCE(ol.net_amount, COALESCE(ol.quantity, 0) * COALESCE(ol.unit_price, 0) - COALESCE(ol.discount_amount, 0)) * ${RATE("so")} AS amount
               FROM sales_order_lines ol
               JOIN sales_orders so ON so.id = ol.sales_order_id
              WHERE so.company_id = $1 AND so.is_posted = true AND ol.item_id IS NOT NULL AND COALESCE(ol.is_deleted, false) = false
                AND COALESCE(so.posting_date, so.posted_at::date, so.order_date)::date BETWEEN $2::date AND $3::date
             UNION ALL
             SELECT cl.item_id, -COALESCE(cl.net_amount, 0) * ${RATE("cn")}
               FROM credit_note_lines cl
               JOIN credit_notes cn ON cn.id = cl.credit_note_id
              WHERE cn.company_id = $1 AND cn.is_posted = true AND cl.item_id IS NOT NULL AND COALESCE(cl.is_deleted, false) = false
                AND COALESCE(cn.posting_date, cn.posted_at::date)::date BETWEEN $2::date AND $3::date
           )
           SELECT COALESCE(i.name, i.item_code, 'Item') AS label, SUM(l.amount) AS value
             FROM lines l LEFT JOIN items i ON i.id = l.item_id
            GROUP BY 1`,
          [companyId, w.yearStart, w.monthEnd],
        );
        return slices(r.rows.map((x) => ({ label: x.label, value: num(x.value) })));
      },
      { total: 0, slices: [] as Slice[] },
    ),

    safe(
      "sales by customer group",
      async () => {
        const r = await pool.query<{ label: string; value: string }>(
          `WITH ${SALES_DOCS}
           SELECT COALESCE(bg.name, 'No group') AS label, SUM(s.amount) AS value
             FROM sales_docs s
             LEFT JOIN parties p ON p.id = s.party_id
             LEFT JOIN crm_buying_groups bg ON bg.id = p.buying_group_id
            WHERE s.d BETWEEN $2::date AND $3::date
            GROUP BY 1`,
          [companyId, w.yearStart, w.monthEnd],
        );
        return slices(r.rows.map((x) => ({ label: x.label, value: num(x.value) })));
      },
      { total: 0, slices: [] as Slice[] },
    ),

    safe(
      "top customers",
      async () => {
        const r = await pool.query(
          `WITH ${SALES_DOCS}
           SELECT s.party_id::text AS id, COALESCE(p.name, 'Customer') AS name, p.customer_code AS code,
                  SUM(s.amount) FILTER (WHERE s.d BETWEEN $2::date AND $3::date) AS ytd,
                  COUNT(*) FILTER (WHERE s.is_invoice = 1 AND s.d BETWEEN $2::date AND $3::date) AS orders,
                  COALESCE(SUM(s.amount) FILTER (WHERE s.d BETWEEN $4::date AND $3::date), 0) AS month_sales,
                  COALESCE(SUM(s.amount) FILTER (WHERE s.d BETWEEN $5::date AND $6::date), 0) AS prev_sales
             FROM sales_docs s
             LEFT JOIN parties p ON p.id = s.party_id
            WHERE s.d BETWEEN $5::date AND $3::date OR s.d BETWEEN $2::date AND $3::date
            GROUP BY s.party_id, p.name, p.customer_code
           HAVING COALESCE(SUM(s.amount) FILTER (WHERE s.d BETWEEN $2::date AND $3::date), 0) > 0
            ORDER BY ytd DESC
            LIMIT 5`,
          [companyId, w.yearStart, w.monthEnd, w.monthStart, w.prevStart, w.prevEnd],
        );
        return r.rows.map((x) => ({
          id: String(x.id),
          name: String(x.name),
          code: (x.code as string | null) ?? null,
          sales: r2(num(x.ytd)),
          orders: num(x.orders),
          growth: pctChange(num(x.month_sales), num(x.prev_sales)),
        }));
      },
      [] as { id: string; name: string; code: string | null; sales: number; orders: number; growth: number | null }[],
    ),
  ]);

  return { month: w.month, label: w.label, prevLabel: w.prevLabel, currencyCode, kpis, trend, products, groups, topCustomers };
}

/* ------------------------------------------------------------------ purchases */

const PURCHASE_DOCS = `
  purchase_docs AS (
    SELECT po.id, po.supplier_id AS party_id,
           COALESCE(po.posting_date, po.invoice_date, po.posted_at::date, po.order_date)::date AS d,
           COALESCE(po.subtotal, 0) * ${RATE("po")} AS amount, 1 AS is_invoice
      FROM purchase_orders po
     WHERE po.company_id = $1 AND (po.is_invoiced = true OR po.is_posted = true)
    UNION ALL
    SELECT dn.id, dn.supplier_id,
           COALESCE((to_jsonb(dn)->>'posting_date')::date, dn.posted_at::date, dn.document_date)::date,
           -COALESCE(dn.subtotal, 0) * ${RATE("dn")}, 0
      FROM debit_notes dn
     WHERE dn.company_id = $1 AND dn.is_posted = true
  )`;

/** Purchase orders still waiting for goods. */
const OPEN_PO = `po.company_id = $1
  AND COALESCE(po.is_invoiced, false) = false AND COALESCE(po.is_posted, false) = false
  AND UPPER(COALESCE(po.status::text, 'OPEN')) NOT IN ('RECEIVED', 'INVOICED', 'CANCELLED', 'CANCELED', 'CLOSED')`;

export async function purchaseDashboard(companyId: string, w: MonthWindow) {
  const [currencyCode, kpis, trend, categories, suppliers, deliveries] = await Promise.all([
    baseCurrency(companyId),

    safe(
      "purchase kpis",
      async () => {
        const r = await pool.query(
          `WITH ${PURCHASE_DOCS}
           SELECT
             COALESCE(SUM(amount) FILTER (WHERE d BETWEEN $2::date AND $3::date), 0) AS month_purchases,
             COALESCE(SUM(amount) FILTER (WHERE d BETWEEN $4::date AND $5::date), 0) AS prev_purchases,
             COALESCE(SUM(amount) FILTER (WHERE d BETWEEN $6::date AND $3::date), 0) AS ytd_purchases,
             COUNT(DISTINCT party_id) FILTER (WHERE is_invoice = 1 AND d BETWEEN $7::date AND $3::date) AS active_suppliers
           FROM purchase_docs`,
          [companyId, w.monthStart, w.monthEnd, w.prevStart, w.prevEnd, w.yearStart, w.last12Start],
        );
        const o = await pool.query(
          `SELECT COUNT(*) FILTER (WHERE po.order_date BETWEEN $2::date AND $3::date) AS month_orders,
                  COUNT(*) FILTER (WHERE po.order_date BETWEEN $4::date AND $5::date) AS prev_orders
             FROM purchase_orders po
            WHERE po.company_id = $1 AND UPPER(COALESCE(po.status::text, '')) NOT IN ('CANCELLED', 'CANCELED')`,
          [companyId, w.monthStart, w.monthEnd, w.prevStart, w.prevEnd],
        );
        const open = await pool.query(
          `SELECT COUNT(*) AS n,
                  COUNT(*) FILTER (WHERE COALESCE(po.expected_date, po.req_receipt_date) < CURRENT_DATE) AS overdue
             FROM purchase_orders po WHERE ${OPEN_PO}`,
          [companyId],
        );
        const k = r.rows[0] ?? {};
        const ord = o.rows[0] ?? {};
        return {
          purchases: r2(num(k.month_purchases)),
          purchasesChange: pctChange(num(k.month_purchases), num(k.prev_purchases)),
          ytdPurchases: r2(num(k.ytd_purchases)),
          orders: num(ord.month_orders),
          ordersChange: pctChange(num(ord.month_orders), num(ord.prev_orders)),
          openOrders: num(open.rows[0]?.n),
          overdueOrders: num(open.rows[0]?.overdue),
          activeSuppliers: num(k.active_suppliers),
        };
      },
      { purchases: 0, purchasesChange: null, ytdPurchases: 0, orders: 0, ordersChange: null, openOrders: 0, overdueOrders: 0, activeSuppliers: 0 },
    ),

    safe(
      "purchase trend",
      async () => {
        const r = await pool.query<{ m: string; amount: string }>(
          `WITH ${PURCHASE_DOCS}
           SELECT to_char(d, 'YYYY-MM') AS m, SUM(amount) AS amount
             FROM purchase_docs
            WHERE d BETWEEN $2::date AND $3::date
            GROUP BY 1`,
          [companyId, w.trend[0].lyStart, w.monthEnd],
        );
        const by = new Map(r.rows.map((x) => [x.m, num(x.amount)]));
        return w.trend.map((t) => ({
          label: t.label,
          current: r2(by.get(t.key) ?? 0),
          previous: r2(by.get(`${Number(t.key.slice(0, 4)) - 1}${t.key.slice(4)}`) ?? 0),
        }));
      },
      w.trend.map((t) => ({ label: t.label, current: 0, previous: 0 })),
    ),

    safe(
      "purchases by category",
      async () => {
        const r = await pool.query<{ label: string; value: string }>(
          `SELECT COALESCE(ic.name, CASE WHEN pl.item_id IS NULL THEN 'G/L lines' ELSE 'No category' END) AS label,
                  SUM(COALESCE(pl.net_amount, COALESCE(pl.quantity, 0) * COALESCE(pl.unit_cost, 0) - COALESCE(pl.discount_amount, 0)) * ${RATE("po")}) AS value
             FROM purchase_order_lines pl
             JOIN purchase_orders po ON po.id = pl.purchase_order_id
             LEFT JOIN items i ON i.id = pl.item_id
             LEFT JOIN item_categories ic ON ic.id = i.category_id
            WHERE po.company_id = $1 AND (po.is_invoiced = true OR po.is_posted = true) AND COALESCE(pl.is_deleted, false) = false
              AND COALESCE(po.posting_date, po.invoice_date, po.posted_at::date, po.order_date)::date BETWEEN $2::date AND $3::date
            GROUP BY 1`,
          [companyId, w.yearStart, w.monthEnd],
        );
        return slices(r.rows.map((x) => ({ label: x.label, value: num(x.value) })));
      },
      { total: 0, slices: [] as Slice[] },
    ),

    safe(
      "supplier performance",
      async () => {
        const r = await pool.query<{ name: string; total: string; on_time: string }>(
          `WITH firsts AS (
             SELECT po.supplier_id, COALESCE(po.expected_date, po.req_receipt_date)::date AS expected, MIN(pr.receipt_date)::date AS received
               FROM purchase_orders po
               JOIN purchase_receipts pr ON pr.purchase_order_id = po.id AND pr.is_posted = true
              WHERE po.company_id = $1 AND COALESCE(po.expected_date, po.req_receipt_date) IS NOT NULL
              GROUP BY po.id, po.supplier_id, COALESCE(po.expected_date, po.req_receipt_date)
           )
           SELECT COALESCE(p.name, 'Supplier') AS name, COUNT(*) AS total, COUNT(*) FILTER (WHERE f.received <= f.expected) AS on_time
             FROM firsts f LEFT JOIN parties p ON p.id = f.supplier_id
            WHERE f.received BETWEEN $2::date AND $3::date
            GROUP BY f.supplier_id, p.name
            ORDER BY COUNT(*) DESC, p.name`,
          [companyId, w.yearStart, w.monthEnd],
        );
        const rows = r.rows.map((x) => ({ name: x.name, total: num(x.total), onTime: num(x.on_time) }));
        const top = rows.slice(0, 4);
        const rest = rows.slice(4);
        const list = top.map((x) => ({ label: x.name, deliveries: x.total, pct: x.total ? Math.round((x.onTime / x.total) * 1000) / 10 : 0 }));
        if (rest.length) {
          const t = rest.reduce((s, x) => s + x.total, 0);
          const o = rest.reduce((s, x) => s + x.onTime, 0);
          list.push({ label: "Others", deliveries: t, pct: t ? Math.round((o / t) * 1000) / 10 : 0 });
        }
        const total = rows.reduce((s, x) => s + x.total, 0);
        const onTime = rows.reduce((s, x) => s + x.onTime, 0);
        return { overall: total ? Math.round((onTime / total) * 1000) / 10 : null, deliveries: total, suppliers: list };
      },
      { overall: null as number | null, deliveries: 0, suppliers: [] as { label: string; deliveries: number; pct: number }[] },
    ),

    safe(
      "upcoming deliveries",
      async () => {
        const r = await pool.query(
          `SELECT po.id::text AS id, po.order_no, COALESCE(p.name, po.supplier_name, 'Supplier') AS supplier,
                  to_char(COALESCE(po.expected_date, po.req_receipt_date), 'YYYY-MM-DD') AS expected,
                  UPPER(COALESCE(po.status::text, 'OPEN')) AS status,
                  ln.first_item, ln.lines, ln.qty, ln.received
             FROM purchase_orders po
             LEFT JOIN parties p ON p.id = po.supplier_id
             LEFT JOIN LATERAL (
               SELECT (ARRAY_AGG(COALESCE(i.name, ic.name, pl.description) ORDER BY pl.line_no NULLS LAST, pl.id))[1] AS first_item,
                      COUNT(*) AS lines, SUM(COALESCE(pl.quantity, 0)) AS qty, SUM(COALESCE(pl.received_quantity, 0)) AS received
                 FROM purchase_order_lines pl
                 LEFT JOIN items i ON i.id = pl.item_id
                 LEFT JOIN item_categories ic ON ic.id = i.category_id
                WHERE pl.purchase_order_id = po.id AND COALESCE(pl.is_deleted, false) = false
             ) ln ON true
            WHERE ${OPEN_PO} AND COALESCE(po.expected_date, po.req_receipt_date) IS NOT NULL
            ORDER BY COALESCE(po.expected_date, po.req_receipt_date), po.order_no
            LIMIT 6`,
          [companyId],
        );
        const today = new Date().toISOString().slice(0, 10);
        return r.rows.map((x) => {
          const lines = num(x.lines);
          const qty = num(x.qty);
          const status =
            String(x.expected) < today ? "Overdue" : x.status === "PARTIALLY_RECEIVED" ? "Part Received" : "Confirmed";
          return {
            id: String(x.id),
            orderNo: String(x.order_no ?? ""),
            supplier: String(x.supplier),
            items: `${x.first_item || "Items"}${lines > 1 ? ` +${lines - 1} more` : ""} – ${qty.toLocaleString("en-GB", { maximumFractionDigits: 2 })} units`,
            expected: String(x.expected),
            status,
          };
        });
      },
      [] as { id: string; orderNo: string; supplier: string; items: string; expected: string; status: string }[],
    ),
  ]);

  return { month: w.month, label: w.label, prevLabel: w.prevLabel, currencyCode, kpis, trend, categories, suppliers, deliveries };
}
