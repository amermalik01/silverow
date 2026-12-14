// app/api/reports/figure-by-gl/route.ts

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

interface DbJournalRecord {
  accountId: string;
  accountCode: string;
  accountName: string;
  postingDate: string;
  documentType: string;
  documentNo: string;
  sourceNo: string;
  lineName: string;
  employeeName: string | null;
  lineAmount: string | number;
  entryNo: string | number;
}

interface TransactionLine {
  postingDate: string;
  documentType: string;
  documentNo: string;
  sourceNo: string;
  name: string;
  employee: string | null;
  amount: number;
  entryNo: number;
}

interface GLGroupBlock {
  accountId: string;
  accountCode: string;
  accountName: string;
  lines: TransactionLine[];
  totalAmount: number;
}

// Replaced the { [key: string]: any } rule with a strict record type map
interface GroupMapContainer {
  [accountId: string]: GLGroupBlock;
}

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { fromDate, toDate, reportType, accountIds, format } = body;

    if (!accountIds || !Array.isArray(accountIds) || accountIds.length === 0) {
      return NextResponse.json(
        { error: "Missing array context parameter 'accountIds'." },
        { status: 400 },
      );
    }

    if (!fromDate || !toDate) {
      return NextResponse.json({ error: "Please choose both the From and To dates." }, { status: 400 });
    }

    // 1. Posted general ledger entries for the chosen accounts in the period.
    //    (Read from gl_ledger_entries: journal_entries has no document type /
    //    source columns, and the ledger holds every posting, not only journals.)
    const dbQuery = `
      SELECT
          coa.id AS "accountId",
          coa.code AS "accountCode",
          coa.name AS "accountName",
          TO_CHAR(gle.posting_date, 'DD/MM/YYYY') AS "postingDate",
          CASE
            WHEN gle.source_type::text = 'FX_VARIANCE' THEN 'Realized FX Variance'
            WHEN gle.source_type::text IN ('GENERAL_JOURNAL', 'GENERAL') THEN 'General Journal'
            ELSE INITCAP(REPLACE(COALESCE(gle.source_type::text, ''), '_', ' '))
          END AS "documentType",
          COALESCE(NULLIF(gle.document_no, ''), NULLIF(gle.source_document_no, ''), gle.entry_no::text, '') AS "documentNo",
          COALESCE(p.customer_code, p.supplier_code, '') AS "sourceNo",
          COALESCE(NULLIF(gle.description, ''), p.name, coa.name) AS "lineName",
          u.name AS "employeeName",
          (COALESCE(gle.debit, 0) - COALESCE(gle.credit, 0)) AS "lineAmount",
          gle.transaction_id AS "entryNo"
      FROM gl_ledger_entries gle
      JOIN chart_of_accounts coa ON coa.id = gle.account_id
      LEFT JOIN parties p ON p.id = gle.party_id
      LEFT JOIN users u ON u.id = gle.posted_by
      WHERE gle.company_id = $1
        AND coa.company_id = $1
        AND gle.account_id = ANY($2::uuid[])
        AND gle.posting_date::date >= $3::date
        AND gle.posting_date::date <= $4::date
      ORDER BY coa.code ASC, gle.posting_date ASC, gle.transaction_id ASC;
    `;

    const dbResult = await pool.query(dbQuery, [
      companyId,
      accountIds,
      fromDate,
      toDate,
    ]);
    const databaseRows = dbResult.rows as DbJournalRecord[];

    // 2. Map and structure rows using the strict typed container interface
    const groupMap: GroupMapContainer = {};

    // Initialize map with accounts to output summary headings even if they have no lines
    const explicitAccountsQuery = `SELECT id, code, name FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[]) ORDER BY code ASC;`;
    const accountsInfo = await pool.query(explicitAccountsQuery, [companyId, accountIds]);

    accountsInfo.rows.forEach((acc) => {
      groupMap[acc.id] = {
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        lines: [],
        totalAmount: 0,
      };
    });

    // Populate transaction data lines cleanly without any type casting bypass anomalies
    databaseRows.forEach((row) => {
      if (row.entryNo && groupMap[row.accountId]) {
        const amt =
          typeof row.lineAmount === "string"
            ? parseFloat(row.lineAmount)
            : row.lineAmount;

        groupMap[row.accountId].lines.push({
          postingDate: row.postingDate,
          documentType: row.documentType,
          documentNo: row.documentNo,
          sourceNo: row.sourceNo,
          name: row.lineName,
          employee: row.employeeName,
          amount: amt,
          entryNo:
            typeof row.entryNo === "string"
              ? parseInt(row.entryNo, 10)
              : row.entryNo,
        });

        groupMap[row.accountId].totalAmount += amt;
      }
    });

    const reportPayload = Object.values(groupMap);

    if (format === "json") {
      return NextResponse.json(reportPayload);
    }

    // 3. Connect downstream dataset blocks directly to jsreport pipeline templates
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
              format === "xlsx" ? "figure-by-gl-excel" : "figure-by-gl-print",
            recipe: format === "xlsx" ? "html-to-xlsx" : "chrome-pdf",
          },
          data: {
            companyName: "Your ERP Client Corp",
            generatedAt: new Date().toISOString(),
            fromDate,
            toDate,
            reportType,
            groups: reportPayload,
          },
        }),
      },
    );

    if (!jsreportResponse.ok)
      throw new Error(
        "jsreport formatting error during Figure By G/L pipeline execution.",
      );

    const reportBuffer = await jsreportResponse.arrayBuffer();
    const contentType =
      format === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf";

    return new NextResponse(Buffer.from(reportBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="figure_by_gl_${toDate}.${format}"`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
