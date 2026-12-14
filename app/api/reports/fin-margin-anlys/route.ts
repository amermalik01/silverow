// app/api/reports/fin-margin-anlys/route.ts
//
// Item(s) Sales Margin Analysis.
// Source: posted sales invoice lines (item lines), by invoice date.
//
//   Sales (LCY)                   = qty × unit price × exchange rate
//   Promotion / discount (LCY)    = line discount × exchange rate
//   Cost (LCY)                    = qty × unit cost
//   Profit Before Promotion (LCY) = Sales − Cost
//   Profit After Promotion (LCY)  = Sales − Promotion − Cost
//
// Unit cost is the actual cost of the stock shipped for the order line
// (inventory cost movements of its sales shipments); when the line has no
// shipment cost, the item's current standard cost is used instead.

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

interface MarginEntry {
  id: string;
  posting_date: string;
  doc_type: string;
  doc_no: string;
  customer_name: string;
  salesperson: string;
  quantity: number;
  uom: string;
  unit_price: number;
  unit_cost: number;
  cost_source: "shipment" | "standard";
  sales_lcy: number;
  promotion_lcy: number;
  cost_lcy: number;
  profit_before: number;
  profit_after: number;
}

interface MarginGroup {
  item_id: string;
  item_no: string;
  description: string;
  total_qty: number;
  total_sales_lcy: number;
  total_promotion_lcy: number;
  total_cost_lcy: number;
  total_profit_before: number;
  total_profit_after: number;
  standard_cost_lines: number;
  entries: MarginEntry[];
}

const ids = (value: string | null) =>
  (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
const r2 = (n: number) => Math.round(n * 100) / 100;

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
    const reportType = searchParams.get("reportType") === "Detailed" ? "Detailed" : "Summary";

    if (!isDate(startDate) || !isDate(endDate)) {
      return NextResponse.json({ error: "Please choose both the From and To dates." }, { status: 400 });
    }
    if (startDate > endDate) {
      return NextResponse.json({ error: "The From date must be on or before the To date." }, { status: 400 });
    }

    const params: unknown[] = [companyId, startDate, endDate];
    const where: string[] = [
      "si.company_id = $1",
      "si.invoice_date::date BETWEEN $2::date AND $3::date",
      "sil.item_id IS NOT NULL",
      "si.is_posted = true",
    ];

    if (itemIds.length) {
      params.push(itemIds);
      where.push(`sil.item_id = ANY($${params.length}::uuid[])`);
    }
    if (customerIds.length) {
      params.push(customerIds);
      where.push(`si.customer_id = ANY($${params.length}::uuid[])`);
    }
    if (salespersonIds.length) {
      params.push(salespersonIds);
      where.push(`sp.id = ANY($${params.length}::uuid[])`);
    }

    const sql = `
      SELECT
        sil.id,
        si.invoice_date AS posting_date,
        'Sales Invoice' AS doc_type,
        COALESCE(si.invoice_no, '-') AS doc_no,
        COALESCE(NULLIF(to_jsonb(si)->>'customer_name', ''), so.customer_name, cust.name, '—') AS customer_name,
        COALESCE(
          NULLIF(sp.display_name, ''),
          NULLIF(TRIM(CONCAT(sp.first_name, ' ', sp.last_name)), ''),
          x.sp_text,
          '—'
        ) AS salesperson,
        x.qty AS quantity,
        COALESCE(u.name, 'Pcs') AS uom,
        x.price * x.rate AS unit_price,
        COALESCE(sc.unit_cost, i.standard_cost, 0) AS unit_cost,
        CASE WHEN sc.unit_cost IS NOT NULL THEN 'shipment' ELSE 'standard' END AS cost_source,
        x.qty * x.price * x.rate AS sales_lcy,
        x.discount * x.rate AS promotion_lcy,
        i.id AS item_id,
        i.item_code AS item_no,
        i.name AS description
      FROM sales_invoice_lines sil
      JOIN sales_invoices si ON si.id = sil.sales_invoice_id
      JOIN items i ON i.id = sil.item_id
      LEFT JOIN uoms u ON u.id = i.base_uom_id
      LEFT JOIN parties cust ON cust.id = si.customer_id
      LEFT JOIN sales_orders so
        ON so.id = COALESCE(sil.sales_order_id, NULLIF(to_jsonb(si)->>'sales_order_id', '')::uuid)
      CROSS JOIN LATERAL (
        SELECT
          COALESCE(NULLIF(si.exchange_rate, 0), 1) AS rate,
          COALESCE(sil.quantity, 0) AS qty,
          COALESCE(sil.unit_price, 0) AS price,
          COALESCE(sil.discount_amount, 0) AS discount,
          COALESCE(NULLIF(to_jsonb(si)->>'salesperson', ''), NULLIF(so.salesperson, '')) AS sp_text
      ) x
      -- Actual cost of the stock shipped for this order line
      LEFT JOIN LATERAL (
        SELECT SUM(ABS(m.total_cost)) / NULLIF(SUM(ABS(m.quantity)), 0) AS unit_cost
        FROM stock_dispatch_lines dl
        JOIN inventory_cost_movements m
          ON m.reference_line_id = dl.id
         AND m.company_id = si.company_id
         AND m.direction = 'OUT'
        WHERE sil.sales_order_line_id IS NOT NULL
          AND dl.sales_order_line_id = sil.sales_order_line_id
          AND dl.item_id = sil.item_id
      ) sc ON true
      LEFT JOIN LATERAL (
        SELECT e.id, e.display_name, e.first_name, e.last_name
        FROM employees e
        WHERE e.company_id = si.company_id
          AND x.sp_text IS NOT NULL
          AND (
            e.id::text = x.sp_text
            OR e.display_name ILIKE x.sp_text
            OR CONCAT(e.first_name, ' ', e.last_name) ILIKE x.sp_text
          )
        LIMIT 1
      ) sp ON true
      WHERE ${where.join(" AND ")}
      ORDER BY i.item_code ASC, si.invoice_date ASC, si.invoice_no ASC
    `;

    const result = await pool.query(sql, params);
    const grouped = new Map<string, MarginGroup>();

    for (const row of result.rows) {
      const key = String(row.item_id);
      let group = grouped.get(key);
      if (!group) {
        group = {
          item_id: row.item_id,
          item_no: row.item_no,
          description: row.description,
          total_qty: 0,
          total_sales_lcy: 0,
          total_promotion_lcy: 0,
          total_cost_lcy: 0,
          total_profit_before: 0,
          total_profit_after: 0,
          standard_cost_lines: 0,
          entries: [],
        };
        grouped.set(key, group);
      }

      const qty = Number(row.quantity) || 0;
      const sales = Number(row.sales_lcy) || 0;
      const promotion = Number(row.promotion_lcy) || 0;
      const unitCost = Number(row.unit_cost) || 0;
      const cost = qty * unitCost;
      const before = sales - cost;
      const after = sales - promotion - cost;

      group.total_qty += qty;
      group.total_sales_lcy += sales;
      group.total_promotion_lcy += promotion;
      group.total_cost_lcy += cost;
      group.total_profit_before += before;
      group.total_profit_after += after;
      if (row.cost_source === "standard") group.standard_cost_lines += 1;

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
          unit_price: r2(Number(row.unit_price) || 0),
          unit_cost: unitCost,
          cost_source: row.cost_source,
          sales_lcy: r2(sales),
          promotion_lcy: r2(promotion),
          cost_lcy: r2(cost),
          profit_before: r2(before),
          profit_after: r2(after),
        });
      }
    }

    const data = [...grouped.values()].map((g) => ({
      ...g,
      total_sales_lcy: r2(g.total_sales_lcy),
      total_promotion_lcy: r2(g.total_promotion_lcy),
      total_cost_lcy: r2(g.total_cost_lcy),
      total_profit_before: r2(g.total_profit_before),
      total_profit_after: r2(g.total_profit_after),
    }));

    // Most profitable first (as the legacy report)
    data.sort((a, b) => b.total_profit_before - a.total_profit_before);

    return NextResponse.json({ success: true, reportType, data });
  } catch (err) {
    console.error("Item Sales Margin Analysis Error:", err);
    return NextResponse.json({ error: "Failed to generate the sales margin analysis." }, { status: 500 });
  }
}
