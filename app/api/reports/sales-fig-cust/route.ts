// app/api/reports/sales-fig-cust/route.ts
//
// Sales Figures By Customer(s): posted sales invoices and posted credit notes for a
// period, in local currency (document amount × exchange rate). Credit notes come
// back as negative amounts so totals are net sales.
//
// Posting a sales order raises its invoice on the order itself
// (sales_orders.sales_invoice_no, amounts from its lines); invoices raised as
// sales_invoices documents are counted too, never twice.
//
// GET ?fromDate&toDate&customerIds&salespersonIds&segmentIds&territoryIds&buyingGroupIds
//     &dateBy=posting|order
// Each document carries its customer's segment, territory and buying group
// (also used by Sales Figures By Buying Group, Segment & Territory).
//   dateBy=posting: invoice date / credit note posting date
//   dateBy=order:   date of the sales order behind the document
//                   (credit notes: the order behind the credited invoice, else the credit note date)

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

const ids = (value: string | null) =>
  (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

/** Employee matched from a free-text salesperson field (id, display name or full name). */
const salespersonJoin = (textExpr: string, companyExpr: string) => `
  LEFT JOIN LATERAL (
    SELECT e.id,
           COALESCE(NULLIF(e.display_name, ''), NULLIF(TRIM(CONCAT(e.first_name, ' ', e.last_name)), '')) AS name
    FROM employees e
    WHERE e.company_id = ${companyExpr}
      AND ${textExpr} IS NOT NULL
      AND (
        e.id::text = ${textExpr}
        OR e.display_name ILIKE ${textExpr}
        OR CONCAT(e.first_name, ' ', e.last_name) ILIKE ${textExpr}
      )
    LIMIT 1
  ) sp ON true`;

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const q = req.nextUrl.searchParams;
    const fromDate = q.get("fromDate");
    const toDate = q.get("toDate");
    const customerIds = ids(q.get("customerIds"));
    const salespersonIds = ids(q.get("salespersonIds"));
    const dateBy = q.get("dateBy") === "order" ? "order" : "posting";
    const segmentIds = ids(q.get("segmentIds"));
    const territoryIds = ids(q.get("territoryIds"));
    const buyingGroupIds = ids(q.get("buyingGroupIds"));

    if (!isDate(fromDate) || !isDate(toDate)) {
      return NextResponse.json({ error: "Please choose both the Start and End dates." }, { status: 400 });
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: "The Start date must be on or before the End date." }, { status: 400 });
    }

    const params: unknown[] = [companyId, fromDate, toDate];
    const extra: string[] = [];
    if (customerIds.length) {
      params.push(customerIds);
      extra.push(`d.customer_id = ANY($${params.length}::uuid[])`);
    }
    if (salespersonIds.length) {
      params.push(salespersonIds);
      extra.push(`d.salesperson_id = ANY($${params.length}::uuid[])`);
    }
    if (segmentIds.length) {
      params.push(segmentIds);
      extra.push(`d.segment_id = ANY($${params.length}::uuid[])`);
    }
    if (territoryIds.length) {
      params.push(territoryIds);
      extra.push(`d.territory_id = ANY($${params.length}::uuid[])`);
    }
    if (buyingGroupIds.length) {
      params.push(buyingGroupIds);
      extra.push(`d.buying_group_id = ANY($${params.length}::uuid[])`);
    }

    const docsCte = `
      WITH docs AS (
        -- Posted sales orders: posting an order raises its sales invoice
        -- (sales_orders.sales_invoice_no) without a sales_invoices row.
        SELECT
          so.id,
          'Invoice' AS doc_type,
          so.sales_invoice_no AS doc_no,
          COALESCE(so.posting_date, so.posted_at, so.order_date)::date AS posting_date,
          so.order_date::date AS order_date,
          so.customer_id,
          COALESCE(p.customer_code, NULLIF(to_jsonb(so)->>'customer_no', ''), '') AS customer_no,
          COALESCE(p.name, NULLIF(so.customer_name, ''), '—') AS customer_name,
          sp.id AS salesperson_id,
          so.id AS order_id,
          p.segment_id,
          p.territory_id,
          p.buying_group_id,
          COALESCE(sp.name, x.sp_text) AS salesperson,
          COALESCE(l.net, so.subtotal, 0) * x.rate AS amount_excl,
          COALESCE(l.vat, so.vat_amount, 0) * x.rate AS vat_amount,
          (COALESCE(l.net, so.subtotal, 0) + COALESCE(l.vat, so.vat_amount, 0)) * x.rate AS amount_incl
        FROM sales_orders so
        LEFT JOIN parties p ON p.id = so.customer_id
        LEFT JOIN LATERAL (
          SELECT
            SUM(COALESCE(ol.net_amount, COALESCE(ol.quantity, 0) * COALESCE(ol.unit_price, 0) - COALESCE(ol.discount_amount, 0))) AS net,
            SUM(COALESCE(ol.vat_amount, 0)) AS vat
          FROM sales_order_lines ol
          WHERE ol.sales_order_id = so.id
            AND COALESCE(ol.is_deleted, false) = false
        ) l ON true
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(NULLIF(so.exchange_rate, 0), 1) AS rate,
            NULLIF(so.salesperson, '') AS sp_text
        ) x
        ${salespersonJoin("x.sp_text", "so.company_id")}
        WHERE so.company_id = $1
          AND so.is_posted = true
          AND NULLIF(so.sales_invoice_no, '') IS NOT NULL

        UNION ALL

        -- Invoices raised as sales_invoices documents (not already counted above)
        SELECT
          si.id,
          'Invoice' AS doc_type,
          si.invoice_no AS doc_no,
          si.invoice_date::date AS posting_date,
          so.order_date::date AS order_date,
          si.customer_id,
          COALESCE(p.customer_code, '') AS customer_no,
          COALESCE(p.name, NULLIF(to_jsonb(si)->>'customer_name', ''), '—') AS customer_name,
          sp.id AS salesperson_id,
          so.id AS order_id,
          p.segment_id,
          p.territory_id,
          p.buying_group_id,
          COALESCE(sp.name, x.sp_text) AS salesperson,
          COALESCE(si.subtotal, 0) * x.rate AS amount_excl,
          COALESCE(si.vat_amount, 0) * x.rate AS vat_amount,
          COALESCE(si.total_amount, 0) * x.rate AS amount_incl
        FROM sales_invoices si
        LEFT JOIN parties p ON p.id = si.customer_id
        LEFT JOIN sales_orders so ON so.id = NULLIF(to_jsonb(si)->>'sales_order_id', '')::uuid
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(NULLIF(si.exchange_rate, 0), 1) AS rate,
            COALESCE(NULLIF(to_jsonb(si)->>'salesperson', ''), NULLIF(so.salesperson, '')) AS sp_text
        ) x
        ${salespersonJoin("x.sp_text", "si.company_id")}
        WHERE si.company_id = $1
          AND si.is_posted = true
          AND NOT (COALESCE(so.is_posted, false) AND NULLIF(so.sales_invoice_no, '') IS NOT NULL)

        UNION ALL

        SELECT
          cn.id,
          'Credit Note' AS doc_type,
          COALESCE(NULLIF(cn.posted_credit_note_no, ''), cn.credit_note_no) AS doc_no,
          cn.posting_date::date AS posting_date,
          COALESCE(cso.order_date::date, cso2.order_date::date, cn.credit_note_date::date) AS order_date,
          cn.customer_id,
          COALESCE(p.customer_code, NULLIF(cn.customer_no, ''), '') AS customer_no,
          COALESCE(p.name, NULLIF(cn.customer_name, ''), '—') AS customer_name,
          sp.id AS salesperson_id,
          COALESCE(cso.id, cso2.id) AS order_id,
          p.segment_id,
          p.territory_id,
          p.buying_group_id,
          COALESCE(sp.name, x.sp_text) AS salesperson,
          -COALESCE(cn.subtotal, 0) * x.rate AS amount_excl,
          -COALESCE(cn.vat_amount, 0) * x.rate AS vat_amount,
          -COALESCE(cn.total_amount, 0) * x.rate AS amount_incl
        FROM credit_notes cn
        LEFT JOIN parties p ON p.id = cn.customer_id
        LEFT JOIN sales_invoices csi ON csi.id = cn.sales_invoice_id
        LEFT JOIN sales_orders cso ON cso.id = NULLIF(to_jsonb(csi)->>'sales_order_id', '')::uuid
        LEFT JOIN LATERAL (
          SELECT o.id, o.order_date
          FROM sales_orders o
          WHERE o.company_id = cn.company_id
            AND NULLIF(cn.sales_invoice, '') IS NOT NULL
            AND o.sales_invoice_no = cn.sales_invoice
          LIMIT 1
        ) cso2 ON true
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(NULLIF(cn.exchange_rate, 0), 1) AS rate,
            NULLIF(cn.salesperson, '') AS sp_text
        ) x
        ${salespersonJoin("x.sp_text", "cn.company_id")}
        WHERE cn.company_id = $1
          AND cn.is_posted = true
      )`;

    const dateColumn = dateBy === "order" ? "d.order_date" : "d.posting_date";

    const sql = `
      ${docsCte}
      SELECT
        d.*,
        ship.name AS ship_to_name,
        ship.city AS ship_to_city,
        to_char(d.posting_date, 'YYYY-MM-DD') AS posting_date_text,
        to_char(d.order_date, 'YYYY-MM-DD') AS order_date_text,
        sg.name AS segment_name,
        tr.name AS territory_name,
        bg.name AS buying_group_name
      FROM docs d
      LEFT JOIN segments sg ON sg.id = d.segment_id
      LEFT JOIN territories tr ON tr.id = d.territory_id
      LEFT JOIN crm_buying_groups bg ON bg.id = d.buying_group_id
      LEFT JOIN LATERAL (
        SELECT a.name, a.city
        FROM sales_order_addresses a
        WHERE d.order_id IS NOT NULL
          AND a.sales_order_id = d.order_id
          AND a.address_type = 'shipping'
        LIMIT 1
      ) ship ON true
      WHERE ${dateColumn} BETWEEN $2::date AND $3::date
        ${extra.length ? `AND ${extra.join(" AND ")}` : ""}
      ORDER BY d.customer_name ASC, d.posting_date ASC, d.doc_no ASC
    `;

    const result = await pool.query(sql, params);

    // Whole-company net sales for the period (no customer / salesperson / group filters),
    // for "share of total company sales".
    let companyTotal: number | null = null;
    if (q.get("withCompanyTotal") === "1") {
      const totalRes = await pool.query<{ total: string }>(
        `${docsCte}
         SELECT COALESCE(SUM(d.amount_excl), 0) AS total
         FROM docs d
         WHERE ${dateColumn} BETWEEN $2::date AND $3::date`,
        [companyId, fromDate, toDate],
      );
      companyTotal = Math.round((Number(totalRes.rows[0]?.total) || 0) * 100) / 100;
    }

    const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

    const data = result.rows.map((r) => ({
      id: r.id,
      doc_type: r.doc_type as "Invoice" | "Credit Note",
      doc_no: r.doc_no || "—",
      posting_date: r.posting_date_text,
      order_date: r.order_date_text,
      customer_id: r.customer_id,
      customer_no: r.customer_no,
      customer_name: r.customer_name,
      salesperson_id: r.salesperson_id,
      salesperson: r.salesperson || "",
      order_id: r.order_id || null,
      ship_to_name: r.ship_to_name || "",
      ship_to_city: r.ship_to_city || "",
      segment_id: r.segment_id,
      segment: r.segment_name || "",
      territory_id: r.territory_id,
      territory: r.territory_name || "",
      buying_group_id: r.buying_group_id,
      buying_group: r.buying_group_name || "",
      amount_excl: r2(r.amount_excl),
      vat_amount: r2(r.vat_amount),
      amount_incl: r2(r.amount_incl),
    }));

    return NextResponse.json({ success: true, dateBy, data, companyTotal }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Sales Figures By Customer Error:", err);
    return NextResponse.json({ error: "Failed to generate the sales figures by customer." }, { status: 500 });
  }
}
