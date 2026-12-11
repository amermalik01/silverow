// lib/services/dashboard/company-dashboard.service.ts
//
// Figures for the company dashboard (and the personal dashboard widgets).
//
// Income / expenses come from the general ledger (posted journal lines on
// revenue / cost-of-sales / expense accounts, same rules as the Profit & Loss
// report). Companies that don't post to the GL yet fall back to the party
// ledgers: sales invoices minus credit notes, purchase invoices minus debit
// notes. Each section is independent: one failing section never breaks the
// page.

import { pool } from "@/lib/db";

export type Range = { from: string; to: string };

export type FinanceBasis = "gl" | "ledger";

const toNumber = (value: unknown) => Number(value) || 0;

export const pctChange = (current: number, previous: number): number | null => {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
};

async function safe<T>(label: string, run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    console.error(`Company dashboard [${label}] failed:`, error);
    return fallback;
  }
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The period of the same length just before `range`. */
export function previousRange({ from, to }: Range): Range {
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const days = Math.max(1, Math.round((t.getTime() - f.getTime()) / 86_400_000) + 1);
  return {
    from: ymd(new Date(f.getTime() - days * 86_400_000)),
    to: ymd(new Date(f.getTime() - 86_400_000)),
  };
}

/* ------------------------------------------------------------------ */
/* SQL pieces                                                           */
/* ------------------------------------------------------------------ */

const LCY = `COALESCE(e.original_amount_lcy, e.original_amount_fcy, 0)`;

/** Sales: invoices +, credit notes - */
const CUSTOMER_SALES = `(
  CASE
    WHEN UPPER(e.document_type) LIKE '%INVOICE%' THEN ABS(${LCY})
    WHEN UPPER(e.document_type) LIKE '%CREDIT%' THEN -ABS(${LCY})
    ELSE 0
  END
)`;

/** Purchases: invoices +, debit notes / credit memos - */
const VENDOR_PURCHASES = `(
  CASE
    WHEN UPPER(e.document_type) LIKE '%INVOICE%' THEN ABS(${LCY})
    WHEN UPPER(e.document_type) LIKE '%DEBIT_NOTE%' OR UPPER(e.document_type) LIKE '%CREDIT%' THEN -ABS(${LCY})
    ELSE 0
  END
)`;

const IS_PAYMENT = `UPPER(e.document_type) LIKE '%PAYMENT%'`;
const IS_REFUND = `UPPER(e.document_type) LIKE '%REFUND%'`;

/*
 * G/L basis reads gl_ledger_entries (both sides of every posting, each on its own
 * posting date), the same source as the chart of accounts, trial balance and P&L.
 * journal_entry_lines was wrong here: a journal line's balancing account is stored on
 * the same line (reference_id), so that side was never counted, and the journal's
 * header date was used instead of the line's posting date.
 */
const GL_DEBIT = `COALESCE(g.debit, 0)`;
const GL_CREDIT = `COALESCE(g.credit, 0)`;

const REVENUE_TYPES = `('revenue', 'turnover', 'income')`;
const EXPENSE_TYPES = `('cost_of_sales', 'direct_costs', 'expense', 'expenses', 'operating_expenses')`;

/* ------------------------------------------------------------------ */
/* Basis                                                                */
/* ------------------------------------------------------------------ */

export async function financeBasis(companyId: string): Promise<FinanceBasis> {
  return safe(
    "basis",
    async () => {
      const res = await pool.query<{ has: boolean }>(
        `
        SELECT EXISTS (
          SELECT 1
          FROM gl_ledger_entries g
          JOIN chart_of_accounts coa ON coa.id = g.account_id
          WHERE g.company_id = $1
            AND (LOWER(coa.account_type::text) IN ${REVENUE_TYPES}
              OR LOWER(coa.account_type::text) IN ${EXPENSE_TYPES})
        ) AS has
        `,
        [companyId],
      );
      return res.rows[0]?.has ? "gl" : "ledger";
    },
    "ledger" as FinanceBasis,
  );
}

/* ------------------------------------------------------------------ */
/* Income & expenses                                                    */
/* ------------------------------------------------------------------ */

async function incomeExpenses(companyId: string, basis: FinanceBasis, range: Range) {
  if (basis === "gl") {
    const res = await pool.query<{ income: string; expenses: string }>(
      `
      SELECT
        COALESCE(SUM(${GL_CREDIT} - ${GL_DEBIT}) FILTER (
          WHERE LOWER(coa.account_type::text) IN ${REVENUE_TYPES}
        ), 0) AS income,
        COALESCE(SUM(${GL_DEBIT} - ${GL_CREDIT}) FILTER (
          WHERE LOWER(coa.account_type::text) IN ${EXPENSE_TYPES}
        ), 0) AS expenses
      FROM gl_ledger_entries g
      JOIN chart_of_accounts coa ON coa.id = g.account_id
      WHERE g.company_id = $1
        AND g.posting_date::date BETWEEN $2::date AND $3::date
      `,
      [companyId, range.from, range.to],
    );
    return { income: toNumber(res.rows[0]?.income), expenses: toNumber(res.rows[0]?.expenses) };
  }

  const [sales, purchases] = await Promise.all([
    pool.query<{ v: string }>(
      `SELECT COALESCE(SUM(${CUSTOMER_SALES}), 0) AS v
       FROM customer_ledger_entries e
       WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date`,
      [companyId, range.from, range.to],
    ),
    pool.query<{ v: string }>(
      `SELECT COALESCE(SUM(${VENDOR_PURCHASES}), 0) AS v
       FROM vendor_ledger_entries e
       WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date`,
      [companyId, range.from, range.to],
    ),
  ]);

  return { income: toNumber(sales.rows[0]?.v), expenses: toNumber(purchases.rows[0]?.v) };
}

/** Income and expenses per month of `year`. */
export async function monthlyTrend(companyId: string, year: number) {
  const basis = await financeBasis(companyId);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const rows = await safe(
    "trend",
    async () => {
      if (basis === "gl") {
        const res = await pool.query<{ m: number; income: string; expenses: string }>(
          `
          SELECT
            EXTRACT(MONTH FROM g.posting_date::date)::int AS m,
            COALESCE(SUM(${GL_CREDIT} - ${GL_DEBIT}) FILTER (
              WHERE LOWER(coa.account_type::text) IN ${REVENUE_TYPES}
            ), 0) AS income,
            COALESCE(SUM(${GL_DEBIT} - ${GL_CREDIT}) FILTER (
              WHERE LOWER(coa.account_type::text) IN ${EXPENSE_TYPES}
            ), 0) AS expenses
          FROM gl_ledger_entries g
          JOIN chart_of_accounts coa ON coa.id = g.account_id
          WHERE g.company_id = $1
            AND g.posting_date::date BETWEEN $2::date AND $3::date
          GROUP BY 1
          `,
          [companyId, from, to],
        );
        return res.rows;
      }

      const res = await pool.query<{ m: number; income: string; expenses: string }>(
        `
        WITH s AS (
          SELECT EXTRACT(MONTH FROM e.posting_date)::int AS m, SUM(${CUSTOMER_SALES}) AS v
          FROM customer_ledger_entries e
          WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date
          GROUP BY 1
        ),
        p AS (
          SELECT EXTRACT(MONTH FROM e.posting_date)::int AS m, SUM(${VENDOR_PURCHASES}) AS v
          FROM vendor_ledger_entries e
          WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date
          GROUP BY 1
        )
        SELECT g.m, COALESCE(s.v, 0) AS income, COALESCE(p.v, 0) AS expenses
        FROM generate_series(1, 12) AS g(m)
        LEFT JOIN s ON s.m = g.m
        LEFT JOIN p ON p.m = g.m
        `,
        [companyId, from, to],
      );
      return res.rows;
    },
    [] as { m: number; income: string; expenses: string }[],
  );

  const months = Array.from({ length: 12 }, (_, i) => {
    const row = rows.find((r) => Number(r.m) === i + 1);
    return { month: i + 1, income: toNumber(row?.income), expenses: toNumber(row?.expenses) };
  });

  return {
    year,
    basis,
    months,
    totals: {
      income: months.reduce((s, m) => s + m.income, 0),
      expenses: months.reduce((s, m) => s + m.expenses, 0),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Sections                                                             */
/* ------------------------------------------------------------------ */

export async function currencyCode(companyId: string): Promise<string> {
  return safe(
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
}

export async function financeKpis(companyId: string, range: Range) {
  const basis = await financeBasis(companyId);
  const prev = previousRange(range);
  const empty = { income: 0, expenses: 0 };

  const [now, before] = await Promise.all([
    safe("income", () => incomeExpenses(companyId, basis, range), empty),
    safe("income_prev", () => incomeExpenses(companyId, basis, prev), empty),
  ]);

  const profit = now.income - now.expenses;
  const prevProfit = before.income - before.expenses;

  return {
    basis,
    income: now.income,
    incomeChange: pctChange(now.income, before.income),
    expenses: now.expenses,
    expensesChange: pctChange(now.expenses, before.expenses),
    profit,
    profitChange: pctChange(profit, prevProfit),
  };
}

export async function salesOrderKpi(companyId: string, range: Range) {
  const prev = previousRange(range);
  return safe(
    "sales_orders",
    async () => {
      const res = await pool.query<{ current: string; previous: string }>(
        `
        SELECT
          COUNT(*) FILTER (WHERE o.order_date::date BETWEEN $2::date AND $3::date) AS current,
          COUNT(*) FILTER (WHERE o.order_date::date BETWEEN $4::date AND $5::date) AS previous
        FROM sales_orders o
        WHERE o.company_id = $1
          AND LOWER(COALESCE(o.status::text, '')) NOT IN ('cancelled', 'canceled')
          AND COALESCE((to_jsonb(o)->>'is_deleted')::boolean, false) = false
        `,
        [companyId, range.from, range.to, prev.from, prev.to],
      );
      const current = toNumber(res.rows[0]?.current);
      const previous = toNumber(res.rows[0]?.previous);
      return { count: current, change: pctChange(current, previous) };
    },
    { count: 0, change: null as number | null },
  );
}

/* ------------------------------------------------------------------ */
/* Bank balances                                                        */
/* ------------------------------------------------------------------ */

/**
 * Money held in the bank: debit − credit on the company's bank accounts in the
 * chart of accounts, from posted G/L entries up to a date.
 *
 * A bank account is an asset account that is linked to a bank account record, or
 * whose own name or a parent's name (heading, sub-category, category) mentions
 * "bank", e.g. everything under "Bank Accounts". Asset only, so "Bank Charges"
 * (an expense) is never counted.
 */
const BANK_ACCOUNTS_CTE = `
  WITH RECURSIVE tree AS (
    SELECT a.id, a.parent_id, a.name::text AS path, 1 AS depth
    FROM chart_of_accounts a
    WHERE a.company_id = $1
    UNION ALL
    SELECT t.id, p.parent_id, t.path || ' / ' || p.name, t.depth + 1
    FROM tree t
    JOIN chart_of_accounts p ON p.id = t.parent_id
    WHERE t.depth < 10
  ),
  bank_coa AS (
    SELECT DISTINCT a.id
    FROM chart_of_accounts a
    JOIN tree t ON t.id = a.id
    WHERE a.company_id = $1
      AND LOWER(COALESCE(a.account_type::text, '')) = 'asset'
      AND (t.path ILIKE '%bank%' OR a.id::text IN (SELECT account_id::text FROM linked_banks))
  )`;

async function linkedBankSql(): Promise<string> {
  // bank_accounts (bank records pointing at their G/L account) is optional.
  const res = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'bank_accounts' AND column_name IN ('account_id', 'company_id')`,
  );
  const cols = new Set(res.rows.map((r) => r.column_name));
  if (!cols.has("account_id")) return `linked_banks AS (SELECT NULL::text AS account_id WHERE FALSE)`;
  return `linked_banks AS (SELECT account_id FROM bank_accounts WHERE account_id IS NOT NULL${
    cols.has("company_id") ? " AND company_id = $1" : ""
  })`;
}

export async function bankBalance(companyId: string, range: Range) {
  const prev = previousRange(range);
  return safe(
    "bank_balance",
    async () => {
      const linked = await linkedBankSql();
      const cte = BANK_ACCOUNTS_CTE.replace("WITH RECURSIVE tree AS (", `WITH RECURSIVE ${linked}, tree AS (`);
      const res = await pool.query<{ current: string; previous: string; accounts: string }>(
        `
        ${cte}
        SELECT
          COALESCE(SUM(g.debit - g.credit) FILTER (WHERE g.posting_date::date <= $2::date), 0) AS current,
          COALESCE(SUM(g.debit - g.credit) FILTER (WHERE g.posting_date::date <= $3::date), 0) AS previous,
          (SELECT COUNT(*) FROM bank_coa b JOIN chart_of_accounts a ON a.id = b.id
            WHERE COALESCE(a.is_active, TRUE) AND COALESCE(a.is_posting, TRUE)) AS accounts
        FROM gl_ledger_entries g
        WHERE g.company_id = $1
          AND g.account_id IN (SELECT id FROM bank_coa)
        `,
        [companyId, range.to, prev.to],
      );
      const current = toNumber(res.rows[0]?.current);
      const previous = toNumber(res.rows[0]?.previous);
      return { balance: current, change: pctChange(current, previous), accounts: toNumber(res.rows[0]?.accounts) };
    },
    { balance: 0, change: null as number | null, accounts: 0 },
  );
}

export async function cashFlow(companyId: string, range: Range) {
  return safe(
    "cash_flow",
    async () => {
      const res = await pool.query<{ customer_in: string; customer_refund: string; vendor_out: string; vendor_refund: string }>(
        `
        SELECT
          (SELECT COALESCE(SUM(ABS(${LCY})) FILTER (WHERE ${IS_PAYMENT}), 0)
           FROM customer_ledger_entries e
           WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date) AS customer_in,
          (SELECT COALESCE(SUM(ABS(${LCY})) FILTER (WHERE ${IS_REFUND}), 0)
           FROM customer_ledger_entries e
           WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date) AS customer_refund,
          (SELECT COALESCE(SUM(ABS(${LCY})) FILTER (WHERE ${IS_PAYMENT}), 0)
           FROM vendor_ledger_entries e
           WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date) AS vendor_out,
          (SELECT COALESCE(SUM(ABS(${LCY})) FILTER (WHERE ${IS_REFUND}), 0)
           FROM vendor_ledger_entries e
           WHERE e.company_id = $1 AND e.posting_date::date BETWEEN $2::date AND $3::date) AS vendor_refund
        `,
        [companyId, range.from, range.to],
      );
      const r = res.rows[0];
      const cashIn = toNumber(r?.customer_in) + toNumber(r?.vendor_refund);
      const cashOut = toNumber(r?.vendor_out) + toNumber(r?.customer_refund);
      return { cashIn, cashOut, net: cashIn - cashOut };
    },
    { cashIn: 0, cashOut: 0, net: 0 },
  );
}

export async function receivablesPayables(companyId: string) {
  return safe(
    "receivables",
    async () => {
      const res = await pool.query<{
        receivables: string;
        receivables_overdue: string;
        payables: string;
        payables_overdue: string;
      }>(
        `
        SELECT
          (SELECT COALESCE(SUM(e.remaining_amount_lcy), 0)
           FROM customer_ledger_entries e
           WHERE e.company_id = $1 AND e.is_open = TRUE) AS receivables,
          (SELECT COALESCE(SUM(e.remaining_amount_lcy), 0)
           FROM customer_ledger_entries e
           WHERE e.company_id = $1 AND e.is_open = TRUE
             AND e.due_date IS NOT NULL AND e.due_date::date < CURRENT_DATE
             AND e.remaining_amount_lcy > 0) AS receivables_overdue,
          (SELECT COALESCE(SUM(e.remaining_amount_lcy), 0)
           FROM vendor_ledger_entries e
           WHERE e.company_id = $1 AND e.is_open = TRUE) AS payables,
          (SELECT COALESCE(SUM(e.remaining_amount_lcy), 0)
           FROM vendor_ledger_entries e
           WHERE e.company_id = $1 AND e.is_open = TRUE
             AND e.due_date IS NOT NULL AND e.due_date::date < CURRENT_DATE
             AND e.remaining_amount_lcy > 0) AS payables_overdue
        `,
        [companyId],
      );
      const r = res.rows[0];
      return {
        receivables: Math.abs(toNumber(r?.receivables)),
        receivablesOverdue: Math.abs(toNumber(r?.receivables_overdue)),
        payables: Math.abs(toNumber(r?.payables)),
        payablesOverdue: Math.abs(toNumber(r?.payables_overdue)),
      };
    },
    { receivables: 0, receivablesOverdue: 0, payables: 0, payablesOverdue: 0 },
  );
}

export type RecentTransaction = {
  id: string;
  side: "customer" | "supplier";
  kind: "sales_invoice" | "purchase_invoice" | "payment" | "credit" | "refund" | "other";
  documentType: string;
  documentNo: string | null;
  documentId: string | null;
  partyId: string | null;
  partyName: string;
  amount: number;
  date: string;
};

export async function recentTransactions(companyId: string, limit = 6): Promise<RecentTransaction[]> {
  return safe(
    "recent",
    async () => {
      const res = await pool.query(
        `
        (
          SELECT e.id, 'customer' AS side, e.document_type, e.document_no, e.document_id,
                 p.id AS party_id, p.name AS party_name, ABS(${LCY}) AS amount,
                 e.posting_date, e.created_at
          FROM customer_ledger_entries e
          LEFT JOIN parties p ON p.id = e.customer_id
          WHERE e.company_id = $1
          ORDER BY e.posting_date DESC, e.created_at DESC NULLS LAST
          LIMIT $2
        )
        UNION ALL
        (
          SELECT e.id, 'supplier' AS side, e.document_type, e.document_no, e.document_id,
                 p.id AS party_id, p.name AS party_name, ABS(${LCY}) AS amount,
                 e.posting_date, e.created_at
          FROM vendor_ledger_entries e
          LEFT JOIN parties p ON p.id = e.vendor_id
          WHERE e.company_id = $1
          ORDER BY e.posting_date DESC, e.created_at DESC NULLS LAST
          LIMIT $2
        )
        ORDER BY posting_date DESC, created_at DESC NULLS LAST
        LIMIT $2
        `,
        [companyId, limit],
      );

      return res.rows.map((r): RecentTransaction => {
        const type = String(r.document_type || "").toUpperCase();
        const side = r.side === "supplier" ? "supplier" : "customer";
        const kind: RecentTransaction["kind"] = type.includes("PAYMENT")
          ? "payment"
          : type.includes("REFUND")
            ? "refund"
            : type.includes("CREDIT") || type.includes("DEBIT_NOTE")
              ? "credit"
              : type.includes("INVOICE")
                ? side === "supplier"
                  ? "purchase_invoice"
                  : "sales_invoice"
                : "other";
        return {
          id: String(r.id),
          side,
          kind,
          documentType: type,
          documentNo: r.document_no ? String(r.document_no) : null,
          documentId: r.document_id ? String(r.document_id) : null,
          partyId: r.party_id ? String(r.party_id) : null,
          partyName: String(r.party_name ?? ""),
          amount: toNumber(r.amount),
          date: new Date(r.posting_date).toISOString(),
        };
      });
    },
    [] as RecentTransaction[],
  );
}

export async function operations(companyId: string) {
  const count = (label: string, sql: string) =>
    safe(
      label,
      async () => {
        const res = await pool.query<{ n: string }>(sql, [companyId]);
        return toNumber(res.rows[0]?.n);
      },
      null as number | null,
    );

  const [openOrders, lowStock, pendingReturns, openTickets, openPurchaseOrders] = await Promise.all([
    count(
      "open_orders",
      `
      SELECT COUNT(*) AS n
      FROM sales_orders o
      WHERE o.company_id = $1
        AND LOWER(COALESCE(o.status::text, 'open')) NOT IN ('closed', 'cancelled', 'canceled', 'invoiced', 'completed')
        AND COALESCE((to_jsonb(o)->>'is_deleted')::boolean, false) = false
      `,
    ),
    count(
      "low_stock",
      `
      WITH stock AS (
        SELECT ile.item_id,
               SUM(CASE WHEN ile.direction = 'IN' THEN ile.quantity ELSE -ile.quantity END) AS qty
        FROM inventory_ledger_entries ile
        WHERE ile.company_id = $1
          AND ile.status <> 'CANCELLED'
        GROUP BY ile.item_id
      )
      SELECT COUNT(*) AS n
      FROM items i
      LEFT JOIN stock s ON s.item_id = i.id
      WHERE i.company_id = $1
        AND COALESCE(NULLIF(i.reorder_qty::text, '')::numeric, 0) > 0
        AND COALESCE(s.qty, 0) <= COALESCE(NULLIF(i.reorder_qty::text, '')::numeric, 0)
      `,
    ),
    count(
      "pending_returns",
      `
      SELECT COUNT(*) AS n
      FROM credit_notes cn
      WHERE cn.company_id = $1
        AND COALESCE(cn.is_posted, false) = false
        AND LOWER(COALESCE(cn.status::text, 'draft')) NOT IN ('posted', 'completed', 'cancelled', 'canceled')
      `,
    ),
    count(
      "tickets",
      `
      SELECT COUNT(*) AS n
      FROM support_tickets st
      WHERE st.company_id = $1
        AND LOWER(COALESCE(st.status::text, 'open')) <> 'closed'
      `,
    ),
    count(
      "open_pos",
      `
      SELECT COUNT(*) AS n
      FROM purchase_orders o
      WHERE o.company_id = $1
        AND LOWER(COALESCE(o.status::text, 'open')) NOT IN ('closed', 'cancelled', 'canceled', 'invoiced', 'completed')
      `,
    ),
  ]);

  return { openOrders, lowStock, pendingReturns, openTickets, openPurchaseOrders };
}
