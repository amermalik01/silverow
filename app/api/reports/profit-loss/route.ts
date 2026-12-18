// app/api/reports/profit-loss/route.ts
//
// Profit & Loss from the general ledger (gl_ledger_entries, by each entry's posting
// date: the same figures as the chart of accounts and the trial balance).
//
// POST { fromDate, toDate, fromAccount?, toAccount?, comparePrior?, compareMode?, format? }
//   compareMode "year" (default): the same dates a year earlier;
//               "period": the period of the same length just before.
//   format "json" (default) → { data, summary, prior }
//   format "pdf" | "xlsx"   → the jsreport templates, as before.

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

type Section = "turnover" | "cost_of_sales" | "expenses" | "gross_profit" | "net_profit";

interface PLReportPayloadRow {
  accountCode: string | null;
  accountName: string;
  rowType: "data" | "section_header" | "section_total" | "grand_total" | "calculated_group";
  section: Section;
  level: number;
  amount: number;
  percentageOfTurnover: number;
  /** Same figure for the prior period of the same length (when asked for). */
  priorAmount: number | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The same date a year earlier (29 Feb -> 28 Feb). */
function lastYear(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

/** The comparison period: the same dates last year, or the period of the same length just before. */
function priorRange(from: string, to: string, mode: "year" | "period" = "period") {
  if (mode === "year") return { from: lastYear(from), to: lastYear(to) };
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const days = Math.round((t.getTime() - f.getTime()) / DAY) + 1;
  const pTo = new Date(f.getTime() - DAY);
  const pFrom = new Date(pTo.getTime() - (days - 1) * DAY);
  return { from: ymd(pFrom), to: ymd(pTo) };
}

function sectionOf(type: string): Section | null {
  const t = (type || "").toLowerCase();
  if (t === "revenue" || t === "turnover" || t === "income") return "turnover";
  if (t === "cost_of_sales" || t === "direct_costs") return "cost_of_sales";
  if (t === "expense" || t === "expenses" || t === "operating_expenses") return "expenses";
  return null;
}

const round = (n: number) => Math.round(n * 100) / 100;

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
    const comparePrior = Boolean(body.comparePrior);
    const compareMode = body.compareMode === "period" ? "period" : "year";
    const format = String(body.format ?? "json");

    if (!DATE.test(fromDate) || !DATE.test(toDate)) {
      return NextResponse.json({ error: "Please choose both the From and To dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The From date must be on or before the To date." }, { status: 400 });
    }

    const prior = priorRange(fromDate, toDate, compareMode);

    // 1. Net movement (debit − credit) per P&L account, this period and the prior one
    const dbResult = await pool.query<{
      accountCode: string;
      accountName: string;
      accountType: string;
      net: string;
      priorNet: string;
    }>(
      `
      WITH activity AS (
        SELECT
          g.account_id,
          SUM(CASE WHEN g.posting_date::date BETWEEN $2::date AND $3::date
                   THEN COALESCE(g.debit, 0) - COALESCE(g.credit, 0) ELSE 0 END) AS net,
          SUM(CASE WHEN g.posting_date::date BETWEEN $4::date AND $5::date
                   THEN COALESCE(g.debit, 0) - COALESCE(g.credit, 0) ELSE 0 END) AS prior_net
        FROM gl_ledger_entries g
        WHERE g.company_id = $1
          AND g.posting_date::date BETWEEN LEAST($2::date, $4::date) AND $3::date
        GROUP BY g.account_id
      )
      SELECT
        coa.code AS "accountCode",
        coa.name AS "accountName",
        coa.account_type::text AS "accountType",
        COALESCE(a.net, 0) AS "net",
        COALESCE(a.prior_net, 0) AS "priorNet"
      FROM chart_of_accounts coa
      LEFT JOIN activity a ON a.account_id = coa.id
      WHERE coa.company_id = $1
        AND COALESCE(coa.is_active, TRUE) = TRUE
        AND ($6 = '' OR coa.code >= $6)
        AND ($7 = '' OR coa.code <= $7)
      ORDER BY coa.code ASC
      `,
      [companyId, fromDate, toDate, prior.from, prior.to, fromAccount, toAccount],
    );

    // 2. Sort accounts into sections. Revenue is a credit balance, so it is turned positive.
    type Line = { code: string; name: string; amount: number; prior: number };
    const lines: Record<"turnover" | "cost_of_sales" | "expenses", Line[]> = { turnover: [], cost_of_sales: [], expenses: [] };

    dbResult.rows.forEach((row) => {
      const section = sectionOf(row.accountType);
      if (!section || section === "gross_profit" || section === "net_profit") return;
      const sign = section === "turnover" ? -1 : 1;
      const amount = round((Number(row.net) || 0) * sign);
      const priorAmount = round((Number(row.priorNet) || 0) * sign);
      if (amount === 0 && (!comparePrior || priorAmount === 0)) return; // nothing to show
      lines[section].push({ code: row.accountCode, name: row.accountName, amount, prior: priorAmount });
    });

    const total = (list: Line[], k: "amount" | "prior") => round(list.reduce((s, l) => s + l[k], 0));
    const turnover = total(lines.turnover, "amount");
    const costOfSales = total(lines.cost_of_sales, "amount");
    const expenses = total(lines.expenses, "amount");
    const grossProfit = round(turnover - costOfSales);
    const netProfit = round(grossProfit - expenses);

    const pTurnover = total(lines.turnover, "prior");
    const pCost = total(lines.cost_of_sales, "prior");
    const pExpenses = total(lines.expenses, "prior");
    const pGross = round(pTurnover - pCost);
    const pNet = round(pGross - pExpenses);

    const pct = (v: number) => (turnover === 0 ? 0 : round((v / turnover) * 100));
    const priorOf = (v: number) => (comparePrior ? v : null);

    // 3. Statement rows
    const payload: PLReportPayloadRow[] = [];
    const block = (section: "turnover" | "cost_of_sales" | "expenses", title: string, totalLabel: string, sum: number, pSum: number) => {
      payload.push({ accountCode: null, accountName: title, rowType: "section_header", section, level: 0, amount: 0, percentageOfTurnover: 0, priorAmount: null });
      lines[section].forEach((l) =>
        payload.push({
          accountCode: l.code,
          accountName: l.name,
          rowType: "data",
          section,
          level: 1,
          amount: l.amount,
          percentageOfTurnover: pct(l.amount),
          priorAmount: priorOf(l.prior),
        }),
      );
      payload.push({ accountCode: null, accountName: totalLabel, rowType: "section_total", section, level: 0, amount: sum, percentageOfTurnover: pct(sum), priorAmount: priorOf(pSum) });
    };

    block("turnover", "Turnover", "Total Turnover", turnover, pTurnover);
    block("cost_of_sales", "Cost of Sales", "Total Cost of Sales", costOfSales, pCost);
    payload.push({
      accountCode: null,
      accountName: "Gross Profit",
      rowType: "calculated_group",
      section: "gross_profit",
      level: 0,
      amount: grossProfit,
      percentageOfTurnover: pct(grossProfit),
      priorAmount: priorOf(pGross),
    });
    block("expenses", "Expenses", "Total Expenses", expenses, pExpenses);
    payload.push({
      accountCode: null,
      accountName: netProfit >= 0 ? "Net Profit" : "Net Loss",
      rowType: "grand_total",
      section: "net_profit",
      level: 0,
      amount: netProfit,
      percentageOfTurnover: pct(netProfit),
      priorAmount: priorOf(pNet),
    });

    const summary = { totalTurnover: turnover, costOfSales, grossProfit, expenses, netProfit };

    if (format === "json") {
      return NextResponse.json(
        {
          data: payload,
          summary,
          prior: comparePrior
            ? { ...prior, mode: compareMode, totalTurnover: pTurnover, costOfSales: pCost, grossProfit: pGross, expenses: pExpenses, netProfit: pNet }
            : null,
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
          name: format === "xlsx" ? "profit-loss-excel-template" : "profit-loss-print-template",
          recipe: format === "xlsx" ? "html-to-xlsx" : "chrome-pdf",
        },
        data: {
          companyName: "Your ERP Client Corp",
          generatedAt: new Date().toISOString(),
          fromDate,
          toDate,
          items: payload,
          summary: { grossProfit, netProfit, totalTurnover: turnover },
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
        "Content-Disposition": `attachment; filename="profit_loss_${fromDate}_to_${toDate}.${format}"`,
      },
    });
  } catch (error) {
    console.error("[PROFIT & LOSS]", error);
    return NextResponse.json({ error: "Failed to generate the profit and loss statement." }, { status: 500 });
  }
}
