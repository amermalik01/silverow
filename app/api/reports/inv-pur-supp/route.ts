// app/api/reports/inv-pur-supp/route.ts
//
// Item Purchases By Supplier(s).
// Source: posted purchase invoices. In this system a posted purchase invoice
// is the purchase order once invoiced (invoice_status = 'INVOICED',
// is_posted = true) — the same source as the "Posted Purchase Invoices &
// Debit Notes" report. Item lines only.
// Amounts are the real line figures in local currency:
//   Amount (LCY)           = line net amount × exchange rate
//   Amount Incl. VAT (LCY) = line gross amount (net + the line's VAT) × exchange rate

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

interface PurchaseEntry {
  id: string;
  posting_date: string;
  invoice_no: string;
  supplier_invoice_no: string;
  supplier_no: string;
  supplier_name: string;
  uom: string;
  quantity: number;
  unit_cost: number;
  amount_lcy: number;
  vat_amount: number;
  amount_incl_vat: number;
}

interface PurchaseGroup {
  item_id: string;
  item_no: string;
  description: string;
  total_qty: number;
  total_amount_lcy: number;
  total_vat_amount: number;
  total_amount_incl_vat: number;
  entries: PurchaseEntry[];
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
    const supplierIds = ids(searchParams.get("supplierIds"));
    const reportType = searchParams.get("reportType") || "Detailed";

    if (!isDate(startDate) || !isDate(endDate)) {
      return NextResponse.json(
        { error: "Start date and End date parameters are mandatory." },
        { status: 400 },
      );
    }

    const params: unknown[] = [companyId, startDate, endDate];
    const where: string[] = [
      "po.company_id = $1",
      "po.invoice_date::date BETWEEN $2::date AND $3::date",
      "po.invoice_status = 'INVOICED'",
      "po.is_posted = true",
      "pol.item_id IS NOT NULL",
      "COALESCE(pol.is_deleted, false) = false",
    ];

    if (itemIds.length) {
      params.push(itemIds);
      where.push(`pol.item_id = ANY($${params.length}::uuid[])`);
    }
    if (supplierIds.length) {
      params.push(supplierIds);
      where.push(`po.supplier_id = ANY($${params.length}::uuid[])`);
    }

    const sql = `
      SELECT
        pol.id,
        po.invoice_date AS posting_date,
        COALESCE(po.purchase_invoice_no, po.order_no, '-') AS invoice_no,
        COALESCE(po.supplier_invoice_no, '') AS supplier_invoice_no,
        COALESCE(po.supplier_no, p.supplier_code, '') AS supplier_no,
        COALESCE(po.supplier_name, p.name, 'Unknown Supplier') AS supplier_name,
        COALESCE(pol.uom_name, u.name, 'Pcs') AS uom,
        COALESCE(pol.invoiced_quantity, pol.quantity, 0) AS quantity,
        COALESCE(pol.unit_cost, 0) * x.rate AS unit_cost,
        x.net * x.rate AS amount_lcy,
        (x.gross - x.net) * x.rate AS vat_amount,
        x.gross * x.rate AS amount_incl_vat,
        i.id AS item_id,
        COALESCE(i.item_code, pol.item_code) AS item_no,
        COALESCE(i.name, pol.item_name, pol.description) AS description
      FROM purchase_order_lines pol
      JOIN purchase_orders po
        ON po.id = pol.purchase_order_id
       AND po.company_id = pol.company_id
      JOIN items i ON i.id = pol.item_id
      LEFT JOIN uoms u ON u.id = COALESCE(pol.uom_id, i.base_uom_id)
      LEFT JOIN parties p ON p.id = po.supplier_id
      CROSS JOIN LATERAL (
        SELECT
          COALESCE(NULLIF(po.exchange_rate, 0), 1) AS rate,
          COALESCE(pol.net_amount, 0) AS net,
          COALESCE(
            pol.gross_amount,
            COALESCE(pol.net_amount, 0) + COALESCE(pol.vat_amount, pol.tax_amount, 0)
          ) AS gross
      ) x
      WHERE ${where.join(" AND ")}
      ORDER BY i.item_code ASC, po.invoice_date ASC, po.purchase_invoice_no ASC
    `;

    const result = await pool.query(sql, params);

    const grouped = new Map<string, PurchaseGroup>();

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

      group.entries.push({
        id: row.id,
        posting_date: row.posting_date,
        invoice_no: row.invoice_no,
        supplier_invoice_no: row.supplier_invoice_no,
        supplier_no: row.supplier_no,
        supplier_name: row.supplier_name,
        uom: row.uom,
        quantity: qty,
        unit_cost: Number(row.unit_cost) || 0,
        amount_lcy: amount,
        vat_amount: vat,
        amount_incl_vat: incl,
      });
    }

    // Summary: one line per supplier for each item.
    if (reportType === "Summary") {
      for (const group of grouped.values()) {
        const bySupplier = new Map<string, PurchaseEntry>();
        for (const e of group.entries) {
          const k = e.supplier_no || e.supplier_name;
          const line = bySupplier.get(k);
          if (!line) {
            bySupplier.set(k, { ...e, invoice_no: "", supplier_invoice_no: "" });
          } else {
            line.quantity += e.quantity;
            line.amount_lcy += e.amount_lcy;
            line.vat_amount += e.vat_amount;
            line.amount_incl_vat += e.amount_incl_vat;
          }
        }
        group.entries = [...bySupplier.values()];
      }
    }

    return NextResponse.json({ success: true, data: [...grouped.values()] });
  } catch (err) {
    const error = err as Error;
    console.error("Item Purchases By Supplier Report Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to generate Item Purchases Report" },
      { status: 500 },
    );
  }
}
