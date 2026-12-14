// app/api/reports/inv-fig-item/route.ts
//
// Sales Figures By Item(s).
// Source: sales lines (item lines only), see lib/reports/sales-lines.ts: lines of
// posted sales orders (their invoice) and of sales_invoices documents.
// Posted by default; "Show only un-posted figures" lists sales_invoices not posted yet.
// Amounts are the real line figures in local currency:
//   Amount (LCY)          = (qty × unit price − line discount) × exchange rate
//   Amount Incl. VAT (LCY) = Amount + the line's own VAT
// Salesperson comes from the sales order behind the invoice.

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";
import { SALES_LINES_CTE, salespersonLateral } from "@/lib/reports/sales-lines";

interface SalesFigureEntry {
  id: string;
  posting_date: string;
  doc_type: string;
  doc_no: string;
  customer_name: string;
  salesperson: string;
  quantity: number;
  uom: string;
  unit_price: number;
  amount_lcy: number;
  vat_amount: number;
  amount_incl_vat: number;
}

interface SalesFigureGroup {
  item_id: string;
  item_no: string;
  description: string;
  total_qty: number;
  total_amount_lcy: number;
  total_vat_amount: number;
  total_amount_incl_vat: number;
  entries: SalesFigureEntry[];
}

const ids = (value: string | null) =>
  (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const itemIds = ids(searchParams.get("itemIds"));
    const customerIds = ids(searchParams.get("customerIds"));
    const salespersonIds = ids(searchParams.get("salespersonIds"));
    const reportType = searchParams.get("reportType") || "Detailed";
    const showUnposted = searchParams.get("showUnposted") === "true";

    if (!isDate(startDate) || !isDate(endDate)) {
      return NextResponse.json(
        { error: "Start date and End date parameters are mandatory." },
        { status: 400 },
      );
    }

    const params: unknown[] = [companyId, startDate, endDate];
    const where: string[] = [
      "sl.company_id = $1",
      "sl.posting_date BETWEEN $2::date AND $3::date",
      "sl.item_id IS NOT NULL",
      showUnposted ? "sl.is_posted = false" : "sl.is_posted = true",
    ];

    if (itemIds.length) {
      params.push(itemIds);
      where.push(`sl.item_id = ANY($${params.length}::uuid[])`);
    }
    if (customerIds.length) {
      params.push(customerIds);
      where.push(`sl.customer_id = ANY($${params.length}::uuid[])`);
    }
    if (salespersonIds.length) {
      params.push(salespersonIds);
      where.push(`sp.id = ANY($${params.length}::uuid[])`);
    }

    const sql = `
      WITH ${SALES_LINES_CTE}
      SELECT
        sl.id,
        to_char(sl.posting_date, 'YYYY-MM-DD') AS posting_date,
        'Sales Invoice' AS doc_type,
        sl.doc_no,
        COALESCE(cust.name, NULLIF(sl.customer_text, ''), '—') AS customer_name,
        COALESCE(sp.name, sl.sp_text, '—') AS salesperson,
        sl.qty AS quantity,
        COALESCE(u.name, 'Pcs') AS uom,
        sl.price * sl.rate AS unit_price,
        (sl.qty * sl.price - sl.discount) * sl.rate AS amount_lcy,
        sl.vat * sl.rate AS vat_amount,
        (sl.qty * sl.price - sl.discount + sl.vat) * sl.rate AS amount_incl_vat,
        i.id AS item_id,
        i.item_code AS item_no,
        i.name AS description
      FROM sales_lines sl
      JOIN items i ON i.id = sl.item_id
      LEFT JOIN uoms u ON u.id = i.base_uom_id
      LEFT JOIN parties cust ON cust.id = sl.customer_id
      ${salespersonLateral("sl.sp_text", "sl.company_id")}
      WHERE ${where.join(" AND ")}
      ORDER BY i.item_code ASC, sl.posting_date ASC, sl.doc_no ASC
    `;

    const result = await pool.query(sql, params);

    const grouped = new Map<string, SalesFigureGroup>();

    for (const row of result.rows) {
      const key = String(row.item_id);
      let group = grouped.get(key);
      if (!group) {
        group = {
          item_id: row.item_id,
          item_no: row.item_no,
          description: row.description,
          total_qty: 0,
          total_amount_lcy: 0,
          total_vat_amount: 0,
          total_amount_incl_vat: 0,
          entries: [],
        };
        grouped.set(key, group);
      }

      const qty = Number(row.quantity) || 0;
      const amount = Number(row.amount_lcy) || 0;
      const vat = Number(row.vat_amount) || 0;
      const incl = Number(row.amount_incl_vat) || 0;

      group.total_qty += qty;
      group.total_amount_lcy += amount;
      group.total_vat_amount += vat;
      group.total_amount_incl_vat += incl;

      if (reportType === "Detailed") {
        group.entries.push({
          id: row.id,
          posting_date: row.posting_date,
          doc_type: row.doc_type,
          doc_no: row.doc_no,
          customer_name: row.customer_name,
          salesperson: row.salesperson,
          quantity: qty,
          uom: row.uom,
          unit_price: Number(row.unit_price) || 0,
          amount_lcy: amount,
          vat_amount: vat,
          amount_incl_vat: incl,
        });
      }
    }

    return NextResponse.json({ success: true, data: [...grouped.values()] });
  } catch (err) {
    const error = err as Error;
    console.error("Sales Figures By Item Report Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to generate Sales Figures Report" },
      { status: 500 },
    );
  }
}
