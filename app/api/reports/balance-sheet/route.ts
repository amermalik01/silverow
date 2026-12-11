// app/api/reports/balance-sheet/route.ts
//
// Balance sheet from the general ledger (gl_ledger_entries by posting date: the same
// figures as the chart of accounts, trial balance and P&L).
//
// POST { asOfDate, comparePrior?, priorAsOfDate?, format? }
//   Balances are cumulative up to the date. Assets are shown as debit balances,
//   liabilities and equity as credit balances. The profit or loss not yet closed to
//   retained earnings (all revenue and expense accounts to date) is added to equity,
//   so the sheet balances. Compare date defaults to the same day a year earlier.
//   format "json" (default) → { data, totals, prior }; "pdf" | "xlsx" → jsreport.

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

type Section = "asset" | "liability" | "equity" | "total_liabilities_equity";

interface BSReportPayloadRow {
  accountCode: string | null;
  accountName: string;
  rowType: "data" | "group_header" | "group_total" | "section_total" | "grand_total" | "calculated_group";
  section: Section;
  /** Heading the account sits under in the chart of accounts. */
  group: string | null;
  level: number;
  amount: number;
  priorAmount: number | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const round = (n: number) => Math.round(n * 100) / 100;

const ASSET = ["asset", "assets", "current_asset", "fixed_asset", "non_current_asset"];
const LIABILITY = ["liability", "liabilities", "current_liability", "long_term_liability", "non_current_liability"];
const EQUITY = ["equity", "capital", "retained_earnings", "owners_equity"];
const PROFIT_LOSS = [
  "revenue", "turnover", "income", "other_income",
  "cost_of_sales", "direct_costs", "expense", "expenses", "operating_expenses",
];

function sectionOf(type: string): "asset" | "liability" | "equity" | "pl" | null {
  const t = (type || "").toLowerCase();
  if (ASSET.includes(t)) return "asset";
  if (LIABILITY.includes(t)) return "liability";
  if (EQUITY.includes(t)) return "equity";
  if (PROFIT_LOSS.includes(t)) return "pl";
  return null;
}

/** Same calendar day a year earlier (29 Feb → 28 Feb). */
function yearBefore(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const asOfDate = String(body.asOfDate ?? "");
    const comparePrior = Boolean(body.comparePrior);
    const format = String(body.format ?? "json");

    if (!DATE.test(asOfDate)) {
      return NextResponse.json({ error: "Please choose the 'As at' date." }, { status: 400 });
    }
    const requestedPrior = String(body.priorAsOfDate ?? "");
    const priorAsOfDate = DATE.test(requestedPrior) ? requestedPrior : yearBefore(asOfDate);

    // 1. Balance (debit − credit) per account at both dates
    const dbResult = await pool.query<{
      code: string;
      name: string;
      account_type: string | null;
      group_name: string | null;
      net: string;
      prior_net: string;
    }>(
      `
      WITH balances AS (
        SELECT
          g.account_id,
          SUM(CASE WHEN g.posting_date::date <= $2::date THEN COALESCE(g.debit, 0) - COALESCE(g.credit, 0) ELSE 0 END) AS net,
          SUM(CASE WHEN g.posting_date::date <= $3::date THEN COALESCE(g.debit, 0) - COALESCE(g.credit, 0) ELSE 0 END) AS prior_net
        FROM gl_ledger_entries g
        WHERE g.company_id = $1
          AND g.posting_date::date <= GREATEST($2::date, $3::date)
        GROUP BY g.account_id
      )
      SELECT
        coa.code,
        coa.name,
        coa.account_type::text AS account_type,
        parent.name AS group_name,
        COALESCE(b.net, 0) AS net,
        COALESCE(b.prior_net, 0) AS prior_net
      FROM chart_of_accounts coa
      LEFT JOIN chart_of_accounts parent ON parent.id = coa.parent_id
      LEFT JOIN balances b ON b.account_id = coa.id
      WHERE coa.company_id = $1
        AND COALESCE(coa.is_active, TRUE) = TRUE
      ORDER BY coa.code ASC
      `,
      [companyId, asOfDate, priorAsOfDate],
    );

    // 2. Sort balances into sections (liabilities and equity shown as credit balances)
    type Line = { code: string; name: string; group: string; amount: number; prior: number };
    const lines: Record<"asset" | "liability" | "equity", Line[]> = { asset: [], liability: [], equity: [] };
    let plNet = 0;
    let plPriorNet = 0;

    dbResult.rows.forEach((row) => {
      const section = sectionOf(row.account_type || "");
      const net = Number(row.net) || 0;
      const priorNet = Number(row.prior_net) || 0;
      if (section === "pl") {
        plNet += net;
        plPriorNet += priorNet;
        return;
      }
      if (!section) return;
      const sign = section === "asset" ? 1 : -1;
      const amount = round(net * sign);
      const prior = round(priorNet * sign);
      if (amount === 0 && (!comparePrior || prior === 0)) return;
      lines[section].push({ code: row.code, name: row.name, group: row.group_name || "Other", amount, prior });
    });

    // Profit not yet closed to retained earnings belongs to the owners: add it to equity.
    const unclosed = round(-plNet);
    const unclosedPrior = round(-plPriorNet);
    if (unclosed !== 0 || (comparePrior && unclosedPrior !== 0)) {
      lines.equity.push({
        code: "",
        name: unclosed >= 0 ? "Profit for the period (not yet closed)" : "Loss for the period (not yet closed)",
        group: "Current Year Earnings",
        amount: unclosed,
        prior: unclosedPrior,
      });
    }

    const sum = (list: Line[], k: "amount" | "prior") => round(list.reduce((s, l) => s + l[k], 0));
    const totals = {
      assets: sum(lines.asset, "amount"),
      liabilities: sum(lines.liability, "amount"),
      equity: sum(lines.equity, "amount"),
      unclosedProfit: unclosed,
    };
    const priorTotals = {
      assets: sum(lines.asset, "prior"),
      liabilities: sum(lines.liability, "prior"),
      equity: sum(lines.equity, "prior"),
      unclosedProfit: unclosedPrior,
    };
    const priorOf = (v: number) => (comparePrior ? v : null);

    // 3. Statement rows: section → heading groups → accounts
    const payload: BSReportPayloadRow[] = [];
    const titles = { asset: "Assets", liability: "Liabilities", equity: "Equity" } as const;

    (["asset", "liability", "equity"] as const).forEach((section) => {
      payload.push({ accountCode: null, accountName: titles[section], rowType: "section_total", section, group: null, level: 0, amount: 0, priorAmount: null });
      const groups = new Map<string, Line[]>();
      lines[section].forEach((l) => groups.set(l.group, [...(groups.get(l.group) ?? []), l]));
      groups.forEach((list, group) => {
        payload.push({ accountCode: null, accountName: group, rowType: "group_header", section, group, level: 1, amount: 0, priorAmount: null });
        list.forEach((l) =>
          payload.push({
            accountCode: l.code || null,
            accountName: l.name,
            rowType: "data",
            section,
            group,
            level: 2,
            amount: l.amount,
            priorAmount: priorOf(l.prior),
          }),
        );
        payload.push({
          accountCode: null,
          accountName: `${group} - Total`,
          rowType: "group_total",
          section,
          group,
          level: 1,
          amount: sum(list, "amount"),
          priorAmount: priorOf(sum(list, "prior")),
        });
      });
      const key = section === "asset" ? "assets" : section === "liability" ? "liabilities" : "equity";
      payload.push({
        accountCode: null,
        accountName: `Total ${titles[section]}`,
        rowType: "calculated_group",
        section,
        group: null,
        level: 0,
        amount: totals[key],
        priorAmount: priorOf(priorTotals[key]),
      });
    });

    payload.push({
      accountCode: null,
      accountName: "Total Liabilities & Equity",
      rowType: "grand_total",
      section: "total_liabilities_equity",
      group: null,
      level: 0,
      amount: round(totals.liabilities + totals.equity),
      priorAmount: priorOf(round(priorTotals.liabilities + priorTotals.equity)),
    });

    if (format === "json") {
      return NextResponse.json(
        {
          data: payload,
          totals: { ...totals, difference: round(totals.assets - totals.liabilities - totals.equity) },
          prior: comparePrior
            ? {
                asOfDate: priorAsOfDate,
                ...priorTotals,
                difference: round(priorTotals.assets - priorTotals.liabilities - priorTotals.equity),
              }
            : null,
          asOfDate,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    // 4. Print / Excel through the jsreport templates
    const jsreportAuth = Buffer.from(
      `${process.env.JSREPORT_USERNAME}:${process.env.JSREPORT_PASSWORD}`,
    ).toString("base64");

    const jsreportResponse = await fetch(`${process.env.JSREPORT_URL}/api/report`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${jsreportAuth}`,
      },
      body: JSON.stringify({
        template: {
          name: format === "xlsx" ? "balance-sheet-excel-template" : "balance-sheet-print-template",
          recipe: format === "xlsx" ? "html-to-xlsx" : "chrome-pdf",
        },
        data: {
          companyName: "Your ERP Client Corp",
          generatedAt: new Date().toISOString(),
          asOfDate,
          priorAsOfDate,
          comparePrior,
          items: payload,
          totals,
        },
      }),
    });

    if (!jsreportResponse.ok) {
      const errText = await jsreportResponse.text();
      throw new Error(`jsreport error response: ${errText}`);
    }

    const reportBuffer = await jsreportResponse.arrayBuffer();
    const contentType =
      format === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf";

    return new NextResponse(Buffer.from(reportBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="balance_sheet_${asOfDate}.${format}"`,
      },
    });
  } catch (error) {
    console.error("[BALANCE SHEET]", error);
    return NextResponse.json({ error: "Failed to generate the balance sheet." }, { status: 500 });
  }
}

/* import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

interface DbQueryResultRow {
  accountCode: string;
  accountName: string;
  accountType: string;
  netBalance: string | number;
}

interface ProcessedRow extends DbQueryResultRow {
  processedAmount: number;
}

interface BSReportPayloadRow {
  accountCode: string | null;
  accountName: string;
  rowType: "data" | "section_total" | "grand_total" | "calculated_group";
  section: "asset" | "liability" | "equity" | "total_liabilities_equity";
  level: number;
  amount: number;
}

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { asOfDate, format } = body;

    if (!asOfDate) {
      return NextResponse.json(
        { error: "Missing cutoff date 'asOfDate'." },
        { status: 400 },
      );
    }

    // 1. Fetch cumulative balances from inception up to target date cutoff
    const dbQuery = `
      WITH cumulative_balances AS (
          SELECT 
              jel.account_id,
              SUM(jel.debit - jel.credit) AS net_balance
          FROM journal_entry_lines jel
          JOIN journal_entries je ON jel.journal_id = je.id
          WHERE je.company_id = $1
            AND je.is_posted = TRUE
            AND je.entry_date <= $2
          GROUP BY jel.account_id
      )
      SELECT 
          coa.code AS "accountCode",
          coa.name AS "accountName",
          coa.account_type::TEXT AS "accountType",
          COALESCE(cb.net_balance, 0) AS "netBalance"
      FROM chart_of_accounts coa
      LEFT JOIN cumulative_balances cb ON coa.id = cb.account_id
      WHERE coa.company_id = $1 
        AND coa.is_active = TRUE
      ORDER BY coa.code ASC;
    `;

    const dbResult = await pool.query(dbQuery, [companyId, asOfDate]);

    const assetRows: ProcessedRow[] = [];
    const liabilityRows: ProcessedRow[] = [];
    const equityRows: ProcessedRow[] = [];

    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalEquity = 0;

    // 2. Classify and transform natural sub-ledger balances
    (dbResult.rows as DbQueryResultRow[]).forEach((row) => {
      const type = row.accountType.toLowerCase();
      const balance =
        typeof row.netBalance === "string"
          ? parseFloat(row.netBalance)
          : row.netBalance;

      if (
        type === "asset" ||
        type === "current_asset" ||
        type === "fixed_asset"
      ) {
        totalAssets += balance; // Debits are naturally positive for assets
        assetRows.push({ ...row, processedAmount: balance });
      } else if (
        type === "liability" ||
        type === "current_liability" ||
        type === "long_term_liability"
      ) {
        const value = balance * -1; // Convert natural credit balance to a positive integer display
        totalLiabilities += value;
        liabilityRows.push({ ...row, processedAmount: value });
      } else if (
        type === "equity" ||
        type === "capital" ||
        type === "retained_earnings"
      ) {
        const value = balance * -1; // Convert natural credit balance to a positive integer display
        totalEquity += value;
        equityRows.push({ ...row, processedAmount: value });
      }
    });

    const bSStatement: BSReportPayloadRow[] = [];

    // --- ASSETS SECTION ---
    bSStatement.push({
      accountCode: null,
      accountName: "Assets",
      rowType: "section_total",
      section: "asset",
      level: 0,
      amount: 0,
    });
    assetRows.forEach((r) => {
      bSStatement.push({
        accountCode: r.accountCode,
        accountName: r.accountName,
        rowType: "data",
        section: "asset",
        level: 1,
        amount: r.processedAmount,
      });
    });
    bSStatement.push({
      accountCode: null,
      accountName: "Total Assets",
      rowType: "calculated_group",
      section: "asset",
      level: 0,
      amount: totalAssets,
    });

    // --- LIABILITIES SECTION ---
    bSStatement.push({
      accountCode: null,
      accountName: "Liabilities",
      rowType: "section_total",
      section: "liability",
      level: 0,
      amount: 0,
    });
    liabilityRows.forEach((r) => {
      bSStatement.push({
        accountCode: r.accountCode,
        accountName: r.accountName,
        rowType: "data",
        section: "liability",
        level: 1,
        amount: r.processedAmount,
      });
    });
    bSStatement.push({
      accountCode: null,
      accountName: "Total Liabilities",
      rowType: "section_total",
      section: "liability",
      level: 0,
      amount: totalLiabilities,
    });

    // --- EQUITY SECTION ---
    bSStatement.push({
      accountCode: null,
      accountName: "Equity / Capitalization",
      rowType: "section_total",
      section: "equity",
      level: 0,
      amount: 0,
    });
    equityRows.forEach((r) => {
      bSStatement.push({
        accountCode: r.accountCode,
        accountName: r.accountName,
        rowType: "data",
        section: "equity",
        level: 1,
        amount: r.processedAmount,
      });
    });
    bSStatement.push({
      accountCode: null,
      accountName: "Total Equity",
      rowType: "section_total",
      section: "equity",
      level: 0,
      amount: totalEquity,
    });

    // --- LIABILITIES AND EQUITY COMBINED BALANCING FOOTER NODE ---
    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
    bSStatement.push({
      accountCode: null,
      accountName: "Total Liabilities and Equity",
      rowType: "grand_total",
      section: "total_liabilities_equity",
      level: 0,
      amount: totalLiabilitiesAndEquity,
    });

    // 3. Serve JSON dataset back to screen matrix
    if (format === "json") {
      return NextResponse.json(bSStatement);
    }

    // 4. Otherwise connect and handle jsreport pipeline parameters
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
        body: JSON.stringify({
          template: {
            name:
              format === "xlsx"
                ? "balance-sheet-excel-template"
                : "balance-sheet-print-template",
            recipe: format === "xlsx" ? "html-to-xlsx" : "chrome-pdf",
          },
          data: {
            companyName: "Your ERP Client Corp",
            generatedAt: new Date().toISOString(),
            asOfDate,
            items: bSStatement,
            isBalanced:
              Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
          },
        }),
      },
    );

    if (!jsreportResponse.ok) {
      const errText = await jsreportResponse.text();
      throw new Error(`jsreport execution failure: ${errText}`);
    }

    const reportBuffer = await jsreportResponse.arrayBuffer();
    const contentType =
      format === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf";

    return new NextResponse(Buffer.from(reportBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="balance_sheet_${asOfDate}.${format}"`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
} */
