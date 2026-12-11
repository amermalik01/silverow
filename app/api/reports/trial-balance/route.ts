// app/api/reports/trial-balance/route.ts
//
// Trial balance from the general ledger (gl_ledger_entries, the same figures the
// chart of accounts shows). For each account: opening balance before the period,
// debits and credits inside it, and the closing balance at its end.
//
// POST { fromDate, toDate, fromAccount?, toAccount?, viewType: "summary" | "detailed" }
//   summary  – posting accounts that have a balance or activity
//   detailed – the whole chart: categories, headings, posting and end-total rows

import { NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

type DbRow = {
  id: string;
  code: string;
  name: string;
  gl_account_type: string | null;
  account_type: string | null;
  range_start_code: string | null;
  range_end_code: string | null;
  depth: number;
  net_opening: string;
  period_debit: string;
  period_credit: string;
};

export type TrialBalanceRow = {
  id: string;
  accountCode: string;
  accountName: string;
  glAccountType: string;
  accountType: string;
  /** Posting accounts carry figures; headings only label, end totals sum a code range. */
  kind: "posting" | "heading" | "total";
  level: number;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
};

const round = (n: number) => Math.round(n * 100) / 100;

/** A signed balance as debit / credit columns. */
const split = (net: number) => ({ debit: net > 0 ? round(net) : 0, credit: net < 0 ? round(-net) : 0 });

function kindOf(glType: string | null): TrialBalanceRow["kind"] {
  const t = (glType || "Posting").toLowerCase();
  if (t === "posting") return "posting";
  if (t === "end total" || t === "total") return "total";
  return "heading";
}

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const fromDate = String(body.fromDate ?? "");
    const toDate = String(body.toDate ?? "");
    const fromAccount = String(body.fromAccount ?? "").trim();
    const toAccount = String(body.toAccount ?? "").trim();
    const viewType = body.viewType === "detailed" ? "detailed" : "summary";

    if (!DATE.test(fromDate) || !DATE.test(toDate)) {
      return NextResponse.json({ error: "Please choose both the From and To dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The From date must be on or before the To date." }, { status: 400 });
    }

    const res = await pool.query<DbRow>(
      `
      WITH RECURSIVE tree AS (
        SELECT a.id, a.parent_id, 0 AS depth
        FROM chart_of_accounts a
        WHERE a.company_id = $1
        UNION ALL
        SELECT t.id, p.parent_id, t.depth + 1
        FROM tree t
        JOIN chart_of_accounts p ON p.id = t.parent_id
        WHERE t.depth < 10
      ),
      depths AS (
        SELECT id, MAX(depth) AS depth FROM tree GROUP BY id
      ),
      activity AS (
        SELECT
          g.account_id,
          SUM(CASE WHEN g.posting_date::date < $2::date THEN COALESCE(g.debit, 0) - COALESCE(g.credit, 0) ELSE 0 END) AS net_opening,
          SUM(CASE WHEN g.posting_date::date >= $2::date THEN COALESCE(g.debit, 0) ELSE 0 END) AS period_debit,
          SUM(CASE WHEN g.posting_date::date >= $2::date THEN COALESCE(g.credit, 0) ELSE 0 END) AS period_credit
        FROM gl_ledger_entries g
        WHERE g.company_id = $1
          AND g.posting_date::date <= $3::date
        GROUP BY g.account_id
      )
      SELECT
        coa.id,
        coa.code,
        coa.name,
        coa.gl_account_type::text AS gl_account_type,
        coa.account_type::text AS account_type,
        coa.range_start_code,
        coa.range_end_code,
        COALESCE(d.depth, 0) AS depth,
        COALESCE(a.net_opening, 0) AS net_opening,
        COALESCE(a.period_debit, 0) AS period_debit,
        COALESCE(a.period_credit, 0) AS period_credit
      FROM chart_of_accounts coa
      LEFT JOIN depths d ON d.id = coa.id
      LEFT JOIN activity a ON a.account_id = coa.id
      WHERE coa.company_id = $1
        AND COALESCE(coa.is_active, TRUE) = TRUE
      ORDER BY coa.code ASC
      `,
      [companyId, fromDate, toDate],
    );

    /* Figures per posting account */
    const rows: TrialBalanceRow[] = res.rows.map((r) => {
      const kind = kindOf(r.gl_account_type);
      const opening = Number(r.net_opening) || 0;
      const pd = Number(r.period_debit) || 0;
      const pc = Number(r.period_credit) || 0;
      const o = split(opening);
      const c = split(opening + pd - pc);
      return {
        id: r.id,
        accountCode: r.code,
        accountName: r.name,
        glAccountType: r.gl_account_type || "Posting",
        accountType: (r.account_type || "").toUpperCase(),
        kind,
        level: Number(r.depth) || 0,
        openingDebit: o.debit,
        openingCredit: o.credit,
        periodDebit: round(pd),
        periodCredit: round(pc),
        closingDebit: c.debit,
        closingCredit: c.credit,
      };
    });

    /* End totals add up the posting accounts in their code range */
    const posting = rows.filter((r) => r.kind === "posting");
    const netOf = (list: TrialBalanceRow[]) => {
      const sum = (k: keyof TrialBalanceRow) => list.reduce((s, r) => s + (Number(r[k]) || 0), 0);
      return {
        opening: sum("openingDebit") - sum("openingCredit"),
        periodDebit: sum("periodDebit"),
        periodCredit: sum("periodCredit"),
        closing: sum("closingDebit") - sum("closingCredit"),
      };
    };
    res.rows.forEach((r, i) => {
      const row = rows[i];
      if (row.kind !== "total" || !r.range_start_code || !r.range_end_code) return;
      const n = netOf(posting.filter((p) => p.accountCode >= r.range_start_code! && p.accountCode <= r.range_end_code!));
      const o = split(n.opening);
      const c = split(n.closing);
      Object.assign(row, {
        openingDebit: o.debit,
        openingCredit: o.credit,
        periodDebit: round(n.periodDebit),
        periodCredit: round(n.periodCredit),
        closingDebit: c.debit,
        closingCredit: c.credit,
      });
    });

    /* Account range filter (by code) */
    const inRange = (r: TrialBalanceRow) =>
      (!fromAccount || r.accountCode >= fromAccount) && (!toAccount || r.accountCode <= toAccount);

    const hasFigures = (r: TrialBalanceRow) =>
      r.openingDebit || r.openingCredit || r.periodDebit || r.periodCredit || r.closingDebit || r.closingCredit;

    const data =
      viewType === "detailed"
        ? rows.filter(inRange)
        : rows.filter((r) => r.kind === "posting" && inRange(r) && hasFigures(r));

    /* Totals: posting accounts only, so nothing is counted twice */
    const counted = posting.filter(inRange);
    const sum = (k: keyof TrialBalanceRow) => round(counted.reduce((s, r) => s + (Number(r[k]) || 0), 0));
    const totals = {
      openingDebit: sum("openingDebit"),
      openingCredit: sum("openingCredit"),
      periodDebit: sum("periodDebit"),
      periodCredit: sum("periodCredit"),
      closingDebit: sum("closingDebit"),
      closingCredit: sum("closingCredit"),
    };

    return NextResponse.json(
      {
        data,
        totals,
        accountsWithActivity: counted.filter(hasFigures).length,
        parameters: { fromDate, toDate, fromAccount, toAccount, viewType },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[TRIAL BALANCE]", error);
    return NextResponse.json({ error: "Failed to generate the trial balance." }, { status: 500 });
  }
}

/* import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { asOfDate, includeUnposted, format } = body;
    // 'format' parameter dictates export logic: 'html' (for printing) or 'xlsx' (Excel)

    // 1. Fetch live data from the database
    const query = `
      WITH ledger_balances AS (
          SELECT jl.chart_of_accounts_id, COALESCE(SUM(jl.debit), 0.00) AS total_debit, COALESCE(SUM(jl.credit), 0.00) AS total_credit
          FROM journal_lines jl
          JOIN journal_entries je ON jl.journal_entry_id = je.id
          WHERE je.company_id = $1 AND je.entry_date <= $2 AND ($3 = TRUE OR je.status = 'posted')
          GROUP BY jl.chart_of_accounts_id
      )
      SELECT coa.code AS "accountCode", coa.name AS "accountName", coa.account_type::TEXT AS "accountType",
             coa.is_summary AS "isSummary", CASE WHEN coa.parent_id IS NULL THEN 0 ELSE 1 END AS "level",
             COALESCE(lb.total_debit, 0.00) AS "debit", COALESCE(lb.total_credit, 0.00) AS "credit"
      FROM chart_of_accounts coa
      LEFT JOIN ledger_balances lb ON coa.id = lb.chart_of_accounts_id
      WHERE coa.company_id = $1 AND coa.is_active = TRUE
      ORDER BY coa.code ASC;
    `;

    const dbResult = await pool.query(query, [
      companyId,
      asOfDate,
      includeUnposted,
    ]);
    const records = dbResult.rows;

    // 2. Prepare the payload structure expected by your jsreport template
    const jsreportPayload = {
      template: {
        // Map recipe based on whether user requested visual print preview or Excel sheet binaries
        name:
          format === "xlsx"
            ? "trial-balance-excel-template"
            : "trial-balance-print-template",
        recipe: format === "xlsx" ? "html-to-xlsx" : "chrome-pdf",
      },
      data: {
        companyName: "Your ERP Client Corp",
        asOfDate: asOfDate,
        generatedAt: new Date().toISOString(),
        items: records,
        totals: {
          debit: records.reduce(
            (sum, r) =>
              sum + (r.level === 0 && r.isSummary ? parseFloat(r.debit) : 0),
            0,
          ),
          credit: records.reduce(
            (sum, r) =>
              sum + (r.level === 0 && r.isSummary ? parseFloat(r.credit) : 0),
            0,
          ),
        },
      },
    };

    // 3. Dispatch the payload to jsreportonline
    const jsreportAuth = Buffer.from(
      `${process.env.JSREPORT_USERNAME}:${process.env.JSREPORT_PASSWORD}`,
    ).toString("base64");

    const jsreportResponse = await fetch(
      `${process.env.JSREPORT_URL}/api/report`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${jsreportAuth}`,
        },
        body: JSON.stringify(jsreportPayload),
      },
    );

    if (!jsreportResponse.ok) {
      const errText = await jsreportResponse.text();
      throw new Error(`jsreport error response: ${errText}`);
    }

    // 4. Pass the binary stream back down to the browser with proper MIME headers
    const reportBuffer = await jsreportResponse.arrayBuffer();
    const contentType =
      format === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf";

    return new NextResponse(Buffer.from(reportBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="trial_balance_${asOfDate}.${format}"`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
} */
