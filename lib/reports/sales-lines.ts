// lib/reports/sales-lines.ts
//
// One source of sales lines for the sales reports.
//
// Posting a sales order raises its invoice on the order itself
// (sales_orders.is_posted + sales_invoice_no, lines in sales_order_lines) without
// creating a sales_invoices row. Invoices can also be raised as sales_invoices
// documents. This CTE returns both, so nothing posted is missed and nothing is
// counted twice (a sales_invoices row for an order that is already posted as an
// invoice is left out).
//
// Columns of "sales_lines":
//   id, company_id, posting_date (date), order_date (date), doc_no, customer_id,
//   customer_text, sp_text (salesperson as stored), rate (to LCY), item_id,
//   qty, price, discount, vat, order_line_id, is_posted, remarks

export const SALES_LINES_CTE = `
  sales_lines AS (
    SELECT
      sil.id,
      si.company_id,
      si.invoice_date::date AS posting_date,
      sio.order_date::date AS order_date,
      COALESCE(si.invoice_no, '-') AS doc_no,
      si.customer_id,
      COALESCE(NULLIF(to_jsonb(si)->>'customer_name', ''), sio.customer_name) AS customer_text,
      COALESCE(NULLIF(to_jsonb(si)->>'salesperson', ''), NULLIF(sio.salesperson, '')) AS sp_text,
      COALESCE(NULLIF(si.exchange_rate, 0), 1) AS rate,
      sil.item_id,
      COALESCE(sil.quantity, 0) AS qty,
      COALESCE(sil.unit_price, 0) AS price,
      COALESCE(sil.discount_amount, 0) AS discount,
      COALESCE(sil.vat_amount, 0) AS vat,
      sil.sales_order_line_id AS order_line_id,
      COALESCE(si.is_posted, false) AS is_posted,
      si.remarks::text AS remarks
    FROM sales_invoice_lines sil
    JOIN sales_invoices si ON si.id = sil.sales_invoice_id
    LEFT JOIN sales_orders sio
      ON sio.id = COALESCE(sil.sales_order_id, NULLIF(to_jsonb(si)->>'sales_order_id', '')::uuid)
    WHERE NOT (COALESCE(sio.is_posted, false) AND NULLIF(sio.sales_invoice_no, '') IS NOT NULL)

    UNION ALL

    SELECT
      ol.id,
      so.company_id,
      COALESCE(so.posting_date, so.posted_at, so.order_date)::date AS posting_date,
      so.order_date::date AS order_date,
      so.sales_invoice_no AS doc_no,
      so.customer_id,
      so.customer_name AS customer_text,
      NULLIF(so.salesperson, '') AS sp_text,
      COALESCE(NULLIF(so.exchange_rate, 0), 1) AS rate,
      ol.item_id,
      COALESCE(ol.quantity, 0) AS qty,
      COALESCE(ol.unit_price, 0) AS price,
      COALESCE(ol.discount_amount, 0) AS discount,
      COALESCE(ol.vat_amount, 0) AS vat,
      ol.id AS order_line_id,
      true AS is_posted,
      COALESCE(NULLIF(to_jsonb(so)->>'remarks', ''), so.notes)::text AS remarks
    FROM sales_order_lines ol
    JOIN sales_orders so ON so.id = ol.sales_order_id
    WHERE COALESCE(ol.is_deleted, false) = false
      AND so.is_posted = true
      AND NULLIF(so.sales_invoice_no, '') IS NOT NULL
  )`;

/** Employee matched from a stored salesperson text (id, display name or full name), as "sp". */
export const salespersonLateral = (textExpr: string, companyExpr: string) => `
  LEFT JOIN LATERAL (
    SELECT
      e.id,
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
