// lib/services/sales/sales-return.service.ts

import type { SalesReturnReceiptLineInput } from "@/types/sales-return-receipt";
import { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { FetchParams, FetchResponse } from "@/types/table";
import {
  SalesReturn,
  SalesReturnAddress,
  SalesReturnAllocation,
  SalesReturnDeAllocationRecord,
  SalesReturnLine,
  SalesReturnPayload,
} from "@/types/sales-return";

type ListSalesInvoicesForReturnParams = {
  companyId: string;
  customerId?: string;
  search?: string;
  page?: number;
  limit?: number;
};

type SalesInvoiceAllocationRow = {
  id: string;
  source_allocation_id: string | null;
  inbound_entry_id: string | null;
  sales_order_line_id: string;
  item_id: string | null;
  warehouse_id: string | null;
  location_id: string | null;
  location_name: string | null;
  quantity: number | string | null;
  batch_no: string | null;
  bin_code: string | null;
  expiry_date: string | null;
  date_received: string | null;
  unit_cost: number | string | null;
};

type ReturnedAllocationRow = {
  source_allocation_id: string;
  returned_quantity: number | string | null;
};

/* ------------------------------------------------------------ energy site link */

let ensureCnLineSiteColumnReady = false;

/**
 * credit_note_lines.energy_site_id links a line to an energy site (Energy > Sites).
 * Also added by scripts/sql/2026-12-16_sales_line_energy_site.sql; checked here (without locking the table)
 * so the screen works before that script has been run.
 */
async function ensureCnLineSiteColumn(db: Pick<PoolClient, "query"> = pool): Promise<void> {
  if (ensureCnLineSiteColumnReady) return;
  const { rows } = await db.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'credit_note_lines' AND column_name = 'energy_site_id'`,
  );
  if (!rows.length) {
    await db.query(`ALTER TABLE credit_note_lines ADD COLUMN IF NOT EXISTS energy_site_id uuid`);
  }
  ensureCnLineSiteColumnReady = true;
}

const normText = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
};
const sameText = (a: unknown, b: unknown) => normText(a) === normText(b);
/** Equal to 6 decimals (numeric columns vs. values worked out in the browser). */
const nearly = (a: unknown, b: unknown) => Math.abs(Number(a ?? 0) - Number(b ?? 0)) < 0.000001;

/** Return allocations as one comparable text: source shipment row + quantity, order-independent. */
const returnSignature = (rows: { source: string; qty: number }[]) =>
  rows
    .filter((r) => r.qty > 0)
    .map((r) => `${r.source}|${r.qty.toFixed(6)}`)
    .sort()
    .join("~");

/**
 * Quantity of a return allocation row. The allocation modal edits `quantity`;
 * `return_quantity` is only the value loaded with the note (it used to be the only one read,
 * so edited and new rows were saved with the old value or not at all).
 */
const allocationQty = (a: { quantity?: unknown; return_quantity?: unknown }) =>
  Number(a.quantity ?? a.return_quantity ?? 0) || 0;

/** The shipment (outbound) stock row a return allocation points to. */
const allocationSource = (a: { source_allocation_id?: unknown; id?: unknown }) =>
  String(a.source_allocation_id || a.id || "");

const ADDRESS_FIELDS = [
  "address_type",
  "name",
  "attention",
  "contact_name",
  "contact_person",
  "phone",
  "email",
  "address_1",
  "address_2",
  "city",
  "state",
  "county",
  "postcode",
  "country",
] as const;
const addressSignature = (a: Record<string, unknown>) =>
  ADDRESS_FIELDS.map((f) => normText(a[f]) ?? "").join("|");

/** Must stay identical to the trigram index idx_cn_search_trgm. */
const CN_SEARCH_EXPRESSION = `(COALESCE(cn.credit_note_no, '') || ' ' || COALESCE(cn.sales_invoice, '') || ' ' || COALESCE(cn.customer_no, '') || ' ' || COALESCE(cn.customer_name, '') || ' ' || COALESCE(cn.cust_return_no, '') || ' ' || COALESCE(cn.cust_order_no, '') || ' ' || COALESCE(cn.reference, ''))`;

export class SalesReturnService {
  /**
   * List paginated Sales Returns (Credit Notes)
   */
  static async listPaginated(
    companyId: string,
    params: FetchParams,
  ): Promise<FetchResponse<SalesReturn>> {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const filters = params.filters || {};
    const search =
      typeof params.search === "string" ? params.search.trim() : "";

    const sortBy = params.sortBy;
    const sortOrder =
      params.sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    const offset = (page - 1) * pageSize;

    // Mapping table column keys to DB table columns
    const SORT_FIELDS: Record<string, string> = {
      posting_date: "cn.posting_date",
      credit_note_date: "cn.credit_note_date",
      credit_note_no: "cn.credit_note_no",
      sales_invoice: "cn.sales_invoice",
      cust_return_no: "cn.cust_return_no",
      cust_order_no: "cn.cust_order_no",
      current_stage: "cos.name",
      sell_to_cust_no: "cn.customer_no",
      sell_to_cust_name: "cn.customer_name",
      // (there is no billing_address column: the city comes from the note's addresses)
      sell_to_city: "cna.city",
      sale_person: "cn.salesperson",
      currency_code: "c.code",
      net_amount: "cn.subtotal",
      vat_amount: "cn.vat_amount",
      grand_total: "cn.total_amount",
      due_date: "cn.due_date",
      requested_delivery_date: "cn.requested_delivery_date",
      dispatch_date: "cn.dispatch_date",
      delivery_date: "cn.delivery_date",
      shipment_method_code: "sm.name",
    };

    const orderByColumn =
      sortBy && SORT_FIELDS[sortBy] ? SORT_FIELDS[sortBy] : "cn.credit_note_no";
    const orderDirection = sortOrder === "ASC" ? "ASC" : "DESC";

    const queryValues: (string | number)[] = [companyId];
    // Same conditions as the partial indexes idx_cn_open_* (status compared as the enum)
    const whereClauses = [
      "cn.company_id = $1",
      "cn.status <> 'completed'",
      "cn.is_posted = false",
    ];

    if (search) {
      queryValues.push(`%${search}%`);
      const searchParam = `$${queryValues.length}`;
      // One expression, identical to idx_cn_search_trgm. Stage, currency, shipment method
      // and salesperson have column filters.
      whereClauses.push(`${CN_SEARCH_EXPRESSION} ILIKE ${searchParam}`);
    }

    // Dynamic Filter Parsing
    Object.entries(filters).forEach(([colKey, filter]) => {
      if (!filter) return;

      if (filter.value !== undefined && filter.value !== "") {
        if (colKey === "currency_code") {
          queryValues.push(String(filter.value));
          whereClauses.push(`c.code = $${queryValues.length}`);
        } else if (colKey === "current_stage") {
          queryValues.push(String(filter.value));
          whereClauses.push(`cos.name = $${queryValues.length}`);
        } else if (colKey === "status") {
          queryValues.push(String(filter.value));
          whereClauses.push(`cn.status::text = $${queryValues.length}`);
        } else if (colKey === "credit_note_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.credit_note_no ILIKE $${queryValues.length}`);
        } else if (colKey === "sales_invoice") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.sales_invoice ILIKE $${queryValues.length}`);
        } else if (colKey === "customer_name") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.customer_name ILIKE $${queryValues.length}`);
        } else if (colKey === "cust_return_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.cust_return_no ILIKE $${queryValues.length}`);
        } else if (colKey === "sale_person") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.salesperson ILIKE $${queryValues.length}`);
        }
      }

      // Date & Range Filters
      if (filter.from !== undefined && filter.from !== "") {
        queryValues.push(filter.from);
        const idx = queryValues.length;
        if (colKey === "posting_date")
          whereClauses.push(`cn.posting_date >= $${idx}::date`);
        if (colKey === "credit_note_date")
          whereClauses.push(`cn.credit_note_date >= $${idx}::date`);
        if (colKey === "net_amount")
          whereClauses.push(`cn.subtotal >= $${idx}::numeric`);
      }

      if (filter.to !== undefined && filter.to !== "") {
        queryValues.push(filter.to);
        const idx = queryValues.length;
        if (colKey === "posting_date")
          whereClauses.push(`cn.posting_date <= $${idx}::date`);
        if (colKey === "credit_note_date")
          whereClauses.push(`cn.credit_note_date <= $${idx}::date`);
        if (colKey === "net_amount")
          whereClauses.push(`cn.subtotal <= $${idx}::numeric`);
      }
    });

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    // Joins. The salesperson by salesperson_id; addresses looked up per row (one row each),
    // so no DISTINCT is needed.
    const joinSql = `
      FROM credit_notes cn
      LEFT JOIN currencies c ON c.id = cn.currency_id
      LEFT JOIN employees e ON e.id = cn.salesperson_id AND e.company_id = cn.company_id
      LEFT JOIN shipment_method sm ON sm.id = cn.shipment_method_id
      LEFT JOIN common_order_stages cos ON cos.id = cn.stage_id
      LEFT JOIN LATERAL (
        SELECT a.address_1, a.address_2, a.city, a.county, a.postcode, a.country, a.phone, a.email
          FROM credit_note_addresses a
         WHERE a.credit_note_id = cn.id AND a.address_type = 'primary'
         LIMIT 1
      ) cna ON true
      LEFT JOIN LATERAL (
        SELECT a.address_1, a.address_2, a.city, a.county, a.postcode
          FROM credit_note_addresses a
         WHERE a.credit_note_id = cn.id AND a.address_type = 'shipping'
         LIMIT 1
      ) ship_a ON true
    `;

    // One query: the page of rows and the total (window count) together
    const dataQueryValues = [...queryValues, pageSize, offset];
    const limitIdx = dataQueryValues.length - 1;
    const offsetIdx = dataQueryValues.length;

    const dataQuery = `
      SELECT
        cn.id,
        cn.credit_note_no,
        cn.sales_invoice,
        cn.cust_return_no,
        cn.cust_order_no,
        cn.posting_date,
        cn.credit_note_date AS offer_date,
        cn.due_date,
        cn.requested_delivery_date,
        cn.dispatch_date,
        cn.delivery_date,
        cn.subtotal AS net_amount,
        cn.vat_amount AS vat_amount,
        cn.total_amount AS grand_total,
        (cn.finance_charges > 0) AS finance_charges_exists,
        (cn.insurance_charges > 0) AS insurance_charges_exists,
        cn.book_in_phone AS book_in_tel,
        cn.book_in_contact AS comm_book_in_contact,
        cn.book_in_email,
        cn.warehouse_ref_no AS warehouse_booking_ref,
        cn.cust_warehouse_ref_no AS customer_warehouse_ref,
        cn.converted_by AS converted_to_so_by_name,

        -- Joined Labels & Classifications
        cos.name AS current_stage,
        cn.customer_no,
        cn.customer_name,
        c.code AS currency_code,
        COALESCE(
          NULLIF(BTRIM(e.display_name), ''),
          NULLIF(BTRIM(CONCAT(e.first_name, ' ', e.last_name)), ''),
          cn.salesperson
        ) AS sale_person,
        sm.name AS shipment_method_code,

        -- Primary / Customer Address details
        cna.address_1 AS customer_address,
        cna.address_2 AS customer_address2,
        cna.city AS city,
        cna.county AS county,
        cna.postcode AS post_code,
        cna.country AS country,
        cna.phone AS phone,
        cna.email AS email,

        -- Shipping Address details
        ship_a.address_1 AS ship_to_address,
        ship_a.address_2 AS ship_to_address2,
        ship_a.city AS ship_to_city,
        ship_a.county AS ship_to_county,
        ship_a.postcode AS ship_to_post_code,

        COUNT(*) OVER() AS total_records
      ${joinSql}
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderDirection} NULLS LAST, cn.id ${orderDirection}
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;

    const dataResult = await pool.query(dataQuery, dataQueryValues);

    let totalRecords = Number(dataResult.rows[0]?.total_records ?? 0);
    // A page past the end returns no rows (and so no window count): count separately then
    if (!dataResult.rows.length && offset > 0) {
      const countResult = await pool.query(`SELECT COUNT(*)::int AS total ${joinSql} ${whereSql}`, queryValues);
      totalRecords = Number(countResult.rows[0]?.total ?? 0);
    }
    for (const row of dataResult.rows) delete row.total_records;

    return {
      data: dataResult.rows,
      totalRecords,
    };
  }

  /**
   * Get a single Credit Note with lines and addresses
   */
  /**
   * Lines of a credit note with their return allocations, as the form uses them.
   * One function for the note screen, the lines route and the save response.
   * Each allocation's `id` is its SOURCE shipment row (what saving needs); the return row's
   * own id is not sent (sending it made the next save fail).
   */
  static async loadLines(db: Pick<PoolClient, "query">, companyId: string, id: string) {
    await ensureCnLineSiteColumn(db);

    const linesPromise = db.query(
      `
      SELECT 
        cnl.*, 
        (cnl.quantity - COALESCE(cnl.returned_quantity, 0)) AS remaining_quantity,
        i.item_code,
        i.name AS item_name,        
        gl.code AS account_code,
        gl.name AS account_name,        
        w.code AS warehouse_code,
        w.name AS warehouse_name,
        cnl.warehouse_location_id AS location_id,
        wl.code AS location_code,
        wl.title AS location_name,
        u.name AS uom_name,
        es.site_no AS energy_site_no,
        (to_jsonb(es)->>'client_site_no') AS energy_client_site_no
      FROM credit_note_lines cnl
      LEFT JOIN items i ON cnl.item_id = i.id AND i.company_id = $2
      LEFT JOIN chart_of_accounts gl ON cnl.gl_account_id = gl.id AND gl.company_id = $2
      LEFT JOIN warehouses w ON cnl.warehouse_id = w.id AND w.company_id = $2
      LEFT JOIN warehouse_locations wl ON cnl.warehouse_id = wl.warehouse_id AND cnl.warehouse_location_id = wl.id AND w.company_id = $2
      LEFT JOIN uoms u ON cnl.uom_id = u.id AND u.company_id = $2
      LEFT JOIN energy_sites es ON es.id = cnl.energy_site_id AND es.company_id = $2
      WHERE cnl.credit_note_id = $1 AND cnl.company_id = $2 AND COALESCE(cnl.is_deleted, false) = false
      ORDER BY cnl.line_no
      `,
      [id, companyId],
    );

    // All return rows of the note's lines in one query (was one sub-query per line)
    const allocationsPromise = db.query(
      `
      SELECT
        ia.id::text AS row_id,
        ia.credit_note_line_id::text AS credit_note_line_id,
        ia.source_allocation_id::text AS source_allocation_id,
        ia.warehouse_location_id::text AS location_id,
        wl.code AS location_code,
        wl.title AS location_name,
        ia.allocated_quantity,
        ia.unit_cost,
        ia.batch_no,
        ia.bin_code,
        ia.serial_no,
        TO_CHAR(ia.expiry_date, 'YYYY-MM-DD') AS expiry_date,
        TO_CHAR(ia.date_received, 'YYYY-MM-DD') AS date_received,
        TO_CHAR(ia.prod_date, 'YYYY-MM-DD') AS prod_date
      FROM inventory_allocations ia
      JOIN credit_note_lines cnl ON cnl.id = ia.credit_note_line_id AND cnl.company_id = ia.company_id
      LEFT JOIN warehouse_locations wl ON wl.id = ia.warehouse_location_id AND wl.company_id = $2
      WHERE cnl.credit_note_id = $1
        AND ia.company_id = $2
        AND ia.status = 'ACTIVE'
      ORDER BY ia.created_at, ia.id
      `,
      [id, companyId],
    );

    const [linesResult, allocationsResult] = await Promise.all([linesPromise, allocationsPromise]);

    const byLine = new Map<string, Record<string, unknown>[]>();
    for (const a of allocationsResult.rows) {
      const qty = Number(a.allocated_quantity) || 0;
      const mapped = {
        id: a.source_allocation_id || a.row_id,
        source_allocation_id: a.source_allocation_id || a.row_id,
        location_id: a.location_id || "",
        location_code: a.location_code || "",
        location_name: a.location_name || "",
        quantity: qty,
        return_quantity: qty,
        unit_cost: Number(a.unit_cost) || 0,
        batch_no: a.batch_no || "",
        // Serial and bin kept apart (the serial used to show the bin code)
        serial_no: a.serial_no || "",
        bin_code: a.bin_code || "",
        expiry_date: a.expiry_date || "",
        date_received: a.date_received || "",
        prod_date: a.prod_date || "",
      };
      const list = byLine.get(a.credit_note_line_id) ?? [];
      list.push(mapped);
      byLine.set(a.credit_note_line_id, list);
    }

    return linesResult.rows.map((line) => ({
      ...line,
      quantity: Number(line.quantity) || 0,
      unit_price: Number(line.unit_price) || 0,
      allocations: byLine.get(String(line.id)) ?? [],
    }));
  }

  static async get(companyId: string, id: string) {
    // Header, lines (with allocations) and addresses are independent: load them in parallel
    const headerPromise = pool.query(
      `
      SELECT cn.*,
        cn.sales_invoice AS invoice_no,
        pt.name AS payment_terms,
        pm.name AS payment_method,
        sm.name AS shipment_method
      FROM credit_notes cn
      LEFT JOIN payment_terms pt ON pt.id = cn.payment_terms_id
      LEFT JOIN payment_method pm ON pm.id = cn.payment_method_id
      LEFT JOIN shipment_method sm ON sm.id = cn.shipment_method_id
      WHERE cn.id = $1 AND cn.company_id = $2
      `,
      [id, companyId],
    );

    const addressPromise = pool.query(
      `SELECT
          id,
          address_type,
          name,
          attention,
          contact_name,
          contact_person,
          phone,
          email,
          address_1,
          address_2,
          city,
          state,
          county,
          postcode,
          country
        FROM credit_note_addresses
        WHERE credit_note_id = $1 AND company_id = $2`,
      [id, companyId],
    );

    const [returnHeaderResult, addressResult, lines] = await Promise.all([
      headerPromise,
      addressPromise,
      this.loadLines(pool, companyId, id),
    ]);

    if (!returnHeaderResult.rows.length) return null;

    return {
      return: returnHeaderResult.rows[0],
      lines,
      primary_address:
        addressResult.rows.find((x) => x.address_type === "primary") || null,
      billing_address:
        addressResult.rows.find((x) => x.address_type === "billing") || null,
      shipping_address:
        addressResult.rows.find((x) => x.address_type === "shipping") || null,
    };
  }

  /**
   * Create a new Sales Return / Credit Note
   */
  static async create(
    companyId: string,
    rawPayload: unknown,
  ): Promise<SalesReturn> {
    const payload = rawPayload as SalesReturnPayload;
    await ensureCnLineSiteColumn();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const returnDoc = payload.returnOrder;

      // Generate sequence number for credit note
      const seqResult = await client.query(
        `SELECT get_next_sequence($1, $2) AS code`,
        [companyId, "sales_return"],
      );
      const creditNoteNo = seqResult.rows[0].code;

      const customerResult = await client.query(
        `SELECT id FROM parties WHERE id = $1 AND company_id = $2`,
        [returnDoc.customer_id, companyId],
      );
      if (!customerResult.rows.length) throw new Error("Customer not found");

      const customerPostingGroupId =
        returnDoc.customer_posting_group_id ||
        returnDoc.sales_posting_group_id ||
        null;

      const vatBusinessPostingGroupId =
        returnDoc.vat_business_posting_group_id || null;

      const returnResult = await client.query(
        `
          INSERT INTO credit_notes (
            company_id,
            credit_note_no,

            customer_id,
            customer_no,
            customer_name,

            bill_to_customer_id,
            bill_to_customer_no,
            bill_to_customer_name,

            salesperson,
            cust_order_no,
            cust_return_no,
            consignment_no,
            link_to_po,
            sales_invoice_id,
            sales_invoice,

            currency_id,
            exchange_rate,

            credit_note_date,
            requested_delivery_date,
            dispatch_date,
            posting_date,
            due_date,

            reference,

            receivable_bank,
            receivable_bank_id,

            payment_terms_id,
            payment_method_id,

            contact,
            book_in_phone,
            book_in_contact,
            book_in_email,

            shipment_method_id,
            shipping_agent,
            shipment_ref_no,
            warehouse_ref_no,

            reason,

            notes,
            internal_notes,

            subtotal,
            vat_amount,
            total_amount,

            status,
            anonymous_customer,

            customer_posting_group_id,
            vat_business_posting_group_id,

            created_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
            $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
            $31, $32, $33, $34, $35, $36, $37, $38, $39, $40,
            $41, $42, $43, $44, $45, NOW()
          )
          RETURNING *;
        `,
        [
          companyId,
          creditNoteNo,

          returnDoc.customer_id,
          returnDoc.customer_no,
          returnDoc.customer_name,

          returnDoc.customer_id,
          returnDoc.customer_no,
          returnDoc.customer_name,

          returnDoc.salesperson,
          returnDoc.cust_order_no,
          returnDoc.reason || null, // mapped to cust_return_no if needed
          null, // consignment_no
          returnDoc.link_to_po,
          returnDoc.sales_invoice_id || null,
          returnDoc.sales_invoice || null,

          returnDoc.currency_id,
          returnDoc.exchange_rate || 1.0,

          returnDoc.credit_note_date || null,
          returnDoc.requested_delivery_date || null,
          returnDoc.dispatch_date || null,
          returnDoc.posting_date?.trim() ? returnDoc.posting_date : null,
          returnDoc.due_date || null,

          returnDoc.reference,

          returnDoc.receivable_bank,
          returnDoc.receivable_bank_id,

          returnDoc.payment_terms_id,
          returnDoc.payment_method_id,

          returnDoc.contact,
          returnDoc.book_in_phone,
          returnDoc.book_in_contact,
          returnDoc.book_in_email,

          returnDoc.shipment_method_id,
          returnDoc.shipping_agent,
          returnDoc.shipment_ref_no,
          returnDoc.warehouse_ref_no,

          returnDoc.reason,

          returnDoc.notes,
          returnDoc.internal_notes,

          returnDoc.subtotal || 0,
          returnDoc.vat_amount || 0,
          returnDoc.total_amount || 0,

          returnDoc.status || "draft",
          returnDoc.anonymous_customer || false,

          customerPostingGroupId,
          vatBusinessPostingGroupId,
        ],
      );

      const createdReturn = returnResult.rows[0];
      let lineNo = 10000;

      for (const line of payload.lines) {
        const entriesWithUndefined = Object.entries(line).map(
          ([key, value]) => [key, value === null ? undefined : value],
        );

        const sanitizedLine = Object.fromEntries(
          entriesWithUndefined,
        ) as SalesReturnLine;

        await this.insertLine(
          client,
          companyId,
          createdReturn.id,
          sanitizedLine,
          lineNo,
        );
        lineNo += 10000;
      }

      if (payload.primary_address) {
        await this.insertAddress(
          client,
          createdReturn.id,
          payload.primary_address,
          companyId,
        );
      }
      if (payload.billing_address) {
        await this.insertAddress(
          client,
          createdReturn.id,
          payload.billing_address,
          companyId,
        );
      }
      if (payload.shipping_address) {
        await this.insertAddress(
          client,
          createdReturn.id,
          payload.shipping_address,
          companyId,
        );
      }

      await client.query("COMMIT");
      return createdReturn;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Update an existing Sales Return / Credit Note
   */
  static async update(
    client: PoolClient,
    companyId: string,
    id: string,
    rawPayload: unknown,
  ): Promise<Awaited<ReturnType<typeof SalesReturnService.loadLines>>> {
    const payload = rawPayload as SalesReturnPayload;
    if (!payload || !payload.returnOrder || !Array.isArray(payload.lines)) {
      throw new Error("Invalid credit note payload.");
    }
    const returnDoc = payload.returnOrder;
    await ensureCnLineSiteColumn(client);

    // Lock the note: two saves at the same time can't mix their lines
    const existingResult = await client.query(
      `SELECT status, is_posted FROM credit_notes WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      [id, companyId],
    );

    if (!existingResult.rows.length) {
      throw new Error("Credit note not found");
    }

    if (
      existingResult.rows[0].is_posted ||
      existingResult.rows[0].status === "posted"
    ) {
      throw new Error("Posted credit note cannot be modified");
    }

    // The customer must be one of this company's parties
    if (returnDoc.customer_id) {
      const customer = await client.query(`SELECT 1 FROM parties WHERE id = $1 AND company_id = $2`, [
        returnDoc.customer_id,
        companyId,
      ]);
      if (!customer.rows.length) throw new Error("Customer not found");
    }

    const customerPostingGroupId =
      returnDoc.customer_posting_group_id ||
      returnDoc.sales_posting_group_id ||
      null;

    const vatBusinessPostingGroupId =
      returnDoc.vat_business_posting_group_id || null;

    const updateQry = `
      UPDATE credit_notes
      SET
        customer_id = $1,
        customer_no = $2,
        customer_name = $3,

        bill_to_customer_id = $4,
        bill_to_customer_no = $5,
        bill_to_customer_name = $6,

        salesperson = $7,
        cust_order_no = $8,
        cust_return_no = $9,
        link_to_po = $10,
        sales_invoice_id = $11,
        sales_invoice = $12,

        currency_id = $13,
        exchange_rate = $14,

        credit_note_date = $15,
        requested_delivery_date = $16,
        dispatch_date = $17,
        posting_date = $18,
        due_date = $19,

        reference = $20,

        receivable_bank = $21,
        receivable_bank_id = $22,

        payment_terms_id = $23,
        payment_method_id = $24,

        contact = $25,
        book_in_phone = $26,
        book_in_contact = $27,
        book_in_email = $28,

        shipment_method_id = $29,
        shipping_agent = $30,
        shipment_ref_no = $31,
        warehouse_ref_no = $32,

        reason = $33,

        notes = $34,
        internal_notes = $35,

        subtotal = $36,
        vat_amount = $37,
        total_amount = $38,

        status = $39,
        anonymous_customer = $40,

        customer_posting_group_id = $41,
        vat_business_posting_group_id = $42,

        updated_at = NOW()
      WHERE id = $43 AND company_id = $44;
    `;

    const qryParams = [
      returnDoc.customer_id,
      returnDoc.customer_no,
      returnDoc.customer_name,

      returnDoc.bill_to_customer_id || returnDoc.customer_id,
      returnDoc.bill_to_customer_no || returnDoc.customer_no,
      returnDoc.bill_to_customer_name || returnDoc.customer_name,

      returnDoc.salesperson,
      returnDoc.cust_order_no,
      returnDoc.reason || null,
      returnDoc.link_to_po,
      returnDoc.sales_invoice_id || null,
      returnDoc.sales_invoice || null,

      returnDoc.currency_id,
      returnDoc.exchange_rate || 1.0,

      returnDoc.credit_note_date || null,
      returnDoc.requested_delivery_date || null,
      returnDoc.dispatch_date || null,
      returnDoc.posting_date?.trim() ? returnDoc.posting_date : null,
      returnDoc.due_date || null,

      returnDoc.reference,

      returnDoc.receivable_bank,
      returnDoc.receivable_bank_id,

      returnDoc.payment_terms_id,
      returnDoc.payment_method_id,

      returnDoc.contact,
      returnDoc.book_in_phone,
      returnDoc.book_in_contact,
      returnDoc.book_in_email,

      returnDoc.shipment_method_id,
      returnDoc.shipping_agent,
      returnDoc.shipment_ref_no,
      returnDoc.warehouse_ref_no,

      returnDoc.reason,

      returnDoc.notes,
      returnDoc.internal_notes,

      returnDoc.subtotal || 0,
      returnDoc.vat_amount || 0,
      returnDoc.total_amount || 0,

      returnDoc.status || "draft",
      returnDoc.anonymous_customer || false,

      customerPostingGroupId,
      vatBusinessPostingGroupId,

      id,
      companyId,
    ];

    // console.log('updateQry ==== ',updateQry);
    // console.log('qryParams ==== ',qryParams);

    await client.query(updateQry, qryParams);

    // Soft delete unlinked line entries
    // Current lines of THIS note and company only, locked (full rows: unchanged lines are
    // not rewritten)
    const existingLinesResult = await client.query(
      `SELECT * FROM credit_note_lines
        WHERE credit_note_id = $1 AND company_id = $2 AND COALESCE(is_deleted, false) = false
        FOR UPDATE`,
      [id, companyId],
    );
    const existingLines = new Map<string, Record<string, unknown>>(
      existingLinesResult.rows.map((row) => [String(row.id), row]),
    );

    // A line id that isn't one of this note's lines is refused (before, a line of any note
    // or company could be updated by its id)
    for (const line of payload.lines) {
      if (line.id && !existingLines.has(String(line.id))) {
        throw new Error("A credit note line does not belong to this credit note. Reload it and try again.");
      }
      if (!Number.isFinite(Number(line.quantity ?? 0)) || Number(line.quantity ?? 0) < 0) {
        throw new Error("Credit note line quantities can't be negative.");
      }
    }

    // Can't credit more than was invoiced: per invoice line, what this note credits plus
    // what other (not deleted) credit notes already credit must stay within the invoice
    // line quantity
    const invoiceLineQty = new Map<string, number>();
    for (const line of payload.lines) {
      const invoiceLineId = (line as { sales_invoice_line_id?: string }).sales_invoice_line_id;
      if (!invoiceLineId) continue;
      invoiceLineQty.set(String(invoiceLineId), (invoiceLineQty.get(String(invoiceLineId)) ?? 0) + Number(line.quantity || 0));
    }
    if (invoiceLineQty.size) {
      const limits = await client.query<{ id: string; line_no: number; invoiced: string; credited_elsewhere: string }>(
        `
        SELECT sol.id::text AS id, sol.line_no, sol.quantity AS invoiced,
               COALESCE((
                 SELECT SUM(cnl.quantity)
                   FROM credit_note_lines cnl
                   JOIN credit_notes cn ON cn.id = cnl.credit_note_id
                  WHERE cnl.sales_invoice_line_id = sol.id
                    AND cnl.company_id = $1
                    AND COALESCE(cnl.is_deleted, false) = false
                    AND cn.id <> $3
               ), 0) AS credited_elsewhere
          FROM sales_order_lines sol
         WHERE sol.id = ANY($2::uuid[]) AND sol.company_id = $1
        `,
        [companyId, [...invoiceLineQty.keys()], id],
      );
      const found = new Map(limits.rows.map((r) => [r.id, r]));
      for (const [invoiceLineId, qty] of invoiceLineQty) {
        const limit = found.get(invoiceLineId);
        if (!limit) throw new Error("A credit note line refers to an invoice line that doesn't exist.");
        const left = Number(limit.invoiced || 0) - Number(limit.credited_elsewhere || 0);
        if (qty > left + 0.000001) {
          throw new Error(
            `Invoice line ${Math.round(Number(limit.line_no || 0) / 10000) || ""}: only ${Math.max(0, left)} left to credit (${qty} requested).`,
          );
        }
      }
    }

    // Remove deleted lines (never one with stock already received) and their draft returns
    const incomingLineIds = new Set(payload.lines.map((x) => x.id).filter(Boolean).map(String));
    const removedIds: string[] = [];
    for (const [existingId, row] of existingLines) {
      if (incomingLineIds.has(existingId)) continue;
      if (Number(row.returned_quantity || 0) > 0) {
        throw new Error(
          `Line ${Math.round(Number(row.line_no || 0) / 10000)} has stock received and cannot be deleted.`,
        );
      }
      removedIds.push(existingId);
    }
    if (removedIds.length) {
      await client.query(
        `UPDATE credit_note_lines SET is_deleted = true, updated_at = NOW()
          WHERE id = ANY($1::uuid[]) AND credit_note_id = $2 AND company_id = $3`,
        [removedIds, id, companyId],
      );
      await client.query(
        `DELETE FROM inventory_allocations
          WHERE company_id = $1 AND credit_note_line_id = ANY($2::uuid[]) AND inbound_entry_id IS NULL`,
        [companyId, removedIds],
      );
    }

    // Current draft return rows of the kept lines, in one query
    const keptIds = [...existingLines.keys()].filter((existingId) => incomingLineIds.has(existingId));
    const draftsByLine = new Map<string, { id: string; source: string; qty: number }[]>();
    if (keptIds.length) {
      const drafts = await client.query<{
        id: string;
        credit_note_line_id: string;
        source_allocation_id: string | null;
        allocated_quantity: string;
      }>(
        `SELECT id::text AS id, credit_note_line_id::text AS credit_note_line_id,
                source_allocation_id::text AS source_allocation_id, allocated_quantity
           FROM inventory_allocations
          WHERE company_id = $1 AND credit_note_line_id = ANY($2::uuid[])
            AND inbound_entry_id IS NULL AND status = 'ACTIVE'`,
        [companyId, keptIds],
      );
      for (const row of drafts.rows) {
        const list = draftsByLine.get(row.credit_note_line_id) ?? [];
        list.push({ id: row.id, source: row.source_allocation_id || row.id, qty: Number(row.allocated_quantity || 0) });
        draftsByLine.set(row.credit_note_line_id, list);
      }
    }

    // Return allocations to rewrite, saved after all lines (see below)
    const allocationWork: {
      lineId: string;
      itemId: string;
      warehouseId: string;
      allocations: SalesReturnDeAllocationRecord[];
    }[] = [];

    let lineNo = 10000;
    for (const line of payload.lines) {
      const existing = line.id ? existingLines.get(String(line.id)) : undefined;
      let lineId: string;

      if (existing) {
        const received = Number(existing.returned_quantity || 0) + Number(existing.cancelled_quantity || 0);
        const rowNo = lineNo / 10000;
        if (Number(existing.returned_quantity || 0) > 0) {
          if (
            !sameText(existing.item_id, line.item_id) ||
            !sameText(existing.line_type, line.line_type || "ITEM") ||
            !sameText(existing.warehouse_id, line.warehouse_id)
          ) {
            throw new Error(`Line ${rowNo}: item, line type and warehouse can't change after stock was received.`);
          }
        }
        if (Number(line.quantity || 0) + 0.000001 < received) {
          throw new Error(`Line ${rowNo}: quantity can't be less than the ${received} already received / cancelled.`);
        }

        const unchanged =
          sameText(existing.line_type, line.line_type || "ITEM") &&
          sameText(existing.item_id, line.item_id) &&
          sameText(existing.item_code, line.item_code) &&
          sameText(existing.item_name, line.item_name) &&
          sameText(existing.gl_account_id, line.gl_account_id) &&
          sameText(existing.account_code, line.account_code) &&
          sameText(existing.description, line.description) &&
          sameText(existing.warehouse_id, line.warehouse_id) &&
          sameText(existing.warehouse_name, line.warehouse_name) &&
          sameText(existing.uom_id, line.uom_id) &&
          sameText(existing.uom_name, line.uom_name) &&
          nearly(existing.quantity, line.quantity) &&
          nearly(existing.unit_price, line.unit_price) &&
          sameText(existing.discount_type, line.discount_type) &&
          nearly(existing.discount_value, line.discount_value) &&
          nearly(existing.discount_amount, line.discount_amount) &&
          nearly(existing.vat_percent, line.vat_percent) &&
          nearly(existing.vat_amount, line.vat_amount) &&
          nearly(existing.net_amount, line.net_amount) &&
          nearly(existing.gross_amount, line.gross_amount) &&
          nearly(existing.line_amount, line.line_amount || line.net_amount) &&
          Number(existing.line_no) === lineNo &&
          sameText(existing.energy_site_id, line.energy_site_id);

        if (!unchanged) {
          await client.query(
            `
            UPDATE credit_note_lines
            SET
              line_type = $1,
              item_id = $2,
              item_code = $3,
              item_name = $4,
              gl_account_id = $5,
              account_code = $6,
              description = $7,
              warehouse_id = $8,
              warehouse_name = $9,
              uom_id = $10,
              uom_name = $11,
              quantity = $12,
              unit_price = $13,
              discount_type = $14,
              discount_value = $15,
              discount_amount = $16,
              vat_percent = $17,
              vat_amount = $18,
              net_amount = $19,
              gross_amount = $20,
              line_amount = $21,
              line_no = $22,
              energy_site_id = $24,
              updated_at = NOW()
            WHERE id = $23 AND credit_note_id = $25 AND company_id = $26
            `,
            [
              line.line_type || "ITEM",
              line.item_id || null,
              line.item_code || null,
              line.item_name || null,
              line.gl_account_id || null,
              line.account_code || null,
              line.description || null,
              line.warehouse_id || null,
              line.warehouse_name || null,
              line.uom_id || null,
              line.uom_name || null,
              line.quantity || 0,
              line.unit_price || 0,
              line.discount_type || null,
              line.discount_value || 0,
              line.discount_amount || 0,
              line.vat_percent || 0,
              line.vat_amount || 0,
              line.net_amount || 0,
              line.gross_amount || 0,
              line.line_amount || line.net_amount || 0,
              lineNo,
              line.id,
              line.energy_site_id || null,
              id,
              companyId,
            ],
          );
        }
        lineId = String(existing.id);
      } else {
        const entriesWithUndefined = Object.entries(line).map(
          ([key, value]) => [key, value === null ? undefined : value],
        );

        const sanitizedLine = Object.fromEntries(
          entriesWithUndefined,
        ) as SalesReturnLine;

        lineId = await this.insertLine(client, companyId, id, sanitizedLine, lineNo);
      }

      // Return allocations: only when sent, and only when they differ from what is stored.
      // A line with stock already received keeps them (the receipt used them).
      const sent = (line as { allocations?: SalesReturnDeAllocationRecord[] }).allocations;
      const isItem = (line.line_type || "ITEM") === "ITEM" && line.item_id;
      const receivedAny = existing ? Number(existing.returned_quantity || 0) > 0 : false;
      if (isItem && !receivedAny && Array.isArray(sent) && line.warehouse_id) {
        const drafts = draftsByLine.get(lineId) ?? [];
        const sourceOfDraft = new Map(drafts.map((d) => [d.id, d.source]));
        const sentSignature = returnSignature(
          sent.map((a) => {
            const key = allocationSource(a);
            return { source: sourceOfDraft.get(key) ?? key, qty: allocationQty(a) };
          }),
        );
        const sameItemAndWarehouse =
          !existing || (sameText(existing.item_id, line.item_id) && sameText(existing.warehouse_id, line.warehouse_id));
        if (!(existing && sameItemAndWarehouse && sentSignature === returnSignature(drafts))) {
          allocationWork.push({
            lineId,
            itemId: String(line.item_id),
            warehouseId: String(line.warehouse_id),
            // Draft ids resolve to their source before the drafts are deleted below
            allocations: sent.map((a) => {
              const key = allocationSource(a);
              return { ...a, source_allocation_id: sourceOfDraft.get(key) ?? key, quantity: allocationQty(a) };
            }) as SalesReturnDeAllocationRecord[],
          });
        }
      }

      lineNo += 10000;
    }

    // Free all changed lines' old return rows first, then save the new ones
    if (allocationWork.length) {
      await client.query(
        `DELETE FROM inventory_allocations
          WHERE company_id = $1 AND credit_note_line_id = ANY($2::uuid[]) AND inbound_entry_id IS NULL`,
        [companyId, allocationWork.map((w) => w.lineId)],
      );
      for (const work of allocationWork) {
        await this.saveLineAllocations(
          client,
          companyId,
          id,
          work.lineId,
          work.itemId,
          work.warehouseId,
          work.allocations,
        );
      }
    }

    // Addresses: rewrite only when one of them changed
    const incomingAddresses = [payload.primary_address, payload.billing_address, payload.shipping_address].filter(
      (a): a is NonNullable<typeof a> => Boolean(a),
    );
    const storedAddresses = await client.query(
      `SELECT * FROM credit_note_addresses WHERE credit_note_id = $1 AND company_id = $2`,
      [id, companyId],
    );
    const sameAddresses =
      storedAddresses.rows.length === incomingAddresses.length &&
      storedAddresses.rows.map(addressSignature).sort().join("\n") ===
        incomingAddresses
          .map((a) => addressSignature(a as unknown as Record<string, unknown>))
          .sort()
          .join("\n");

    if (!sameAddresses) {
      await client.query(
        `DELETE FROM credit_note_addresses WHERE credit_note_id = $1 AND company_id = $2`,
        [id, companyId],
      );
      for (const address of incomingAddresses) {
        await this.insertAddress(client, id, address, companyId);
      }
    }

    await this.recalculateStatus(client, id);

    // The saved lines, complete (names, remaining quantity, allocations)
    return this.loadLines(client, companyId, id);
  }

  /**
   * Delete a Sales Return / Credit Note shell
   */
  static async delete(companyId: string, id: string): Promise<void> {
    const existing = await pool.query(
      `SELECT status, is_posted FROM credit_notes WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );

    if (!existing.rows.length) {
      throw new Error("Credit note not found");
    }

    if (
      existing.rows[0].is_posted ||
      existing.rows[0].status === "posted" ||
      existing.rows[0].status === "completed" ||
      existing.rows[0].status === "processing"
    ) {
      throw new Error(
        "Cannot delete document shell while historical ledger or inventory entries remain linked.",
      );
    }

    const result = await pool.query(
      `DELETE FROM credit_notes WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );

    if (!result.rowCount) {
      throw new Error("Credit note not found");
    }
  }

  /**
   * Insert line entry into credit_note_lines
   */
  static async insertLine(
    client: PoolClient,
    companyId: string,
    creditNoteId: string,
    line: SalesReturnLine,
    lineNo: number,
  ): Promise<string> {
    const inserted = await client.query<{ id: string }>(
      `
      INSERT INTO credit_note_lines (
        company_id,
        credit_note_id,
        sales_invoice_line_id,

        line_no,
        line_type,

        item_id,
        item_code,
        item_name,
        gl_account_id,
        account_code,

        description,

        warehouse_id,
        warehouse_name,

        uom_id,
        uom_name,

        quantity,
        returned_quantity,

        unit_price,

        discount_type,
        discount_value,
        discount_amount,

        vat_percent,
        vat_amount,

        net_amount,
        gross_amount,
        line_amount,

        energy_site_id,

        is_deleted,

        created_at
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25,
        $26, $27,
        false,
        NOW()
      )
      RETURNING id
      `,
      [
        companyId,
        creditNoteId,
        line.sales_invoice_line_id || null, // maps to sales_invoice_line_id
        lineNo,
        line.line_type || "ITEM",

        line.item_id || null,
        line.item_code || null,
        line.item_name || null,
        line.gl_account_id || null,
        line.account_code || null,

        line.description || null,

        line.warehouse_id || null,
        line.warehouse_name || null,

        line.uom_id || null,
        line.uom_name || null,

        line.quantity || 0,
        0, // initial returned_quantity

        line.unit_price || 0,

        line.discount_type || null,
        line.discount_value || 0,
        line.discount_amount || 0,

        line.vat_percent || 0,
        line.vat_amount || 0,

        line.net_amount || 0,
        line.gross_amount || 0,
        line.line_amount || line.net_amount || 0,
        line.energy_site_id || null,
      ],
    );
    return String(inserted.rows[0].id);
  }

  /**
   * Insert credit note address details
   */
  private static async insertAddress(
    client: PoolClient,
    creditNoteId: string,
    address: SalesReturnAddress,
    companyId: string,
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO credit_note_addresses (
        credit_note_id,
        company_id,
        address_type,

        name,
        attention,

        phone,
        email,

        address_1,
        address_2,

        city,
        state,
        county,

        postcode,
        country,

        contact_person,
        contact_name
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16
      )
      `,
      [
        creditNoteId,
        companyId,
        address.address_type,

        address.name,
        address.attention,

        address.phone,
        address.email,

        address.address_1,
        address.address_2,

        address.city,
        address.state,
        address.county,

        address.postcode,
        address.country,

        address.contact_person,
        address.contact_name,
      ],
    );
  }

  /**
   * Recalculate status for credit notes
   */
  static async recalculateStatus(
    client: PoolClient,
    creditNoteId: string,
  ): Promise<void> {
    const result = await client.query(
      `
      SELECT quantity, COALESCE(returned_quantity, 0) AS returned_quantity, COALESCE(cancelled_quantity, 0) as cancelled_quantity
      FROM credit_note_lines
      WHERE credit_note_id = $1 
        AND COALESCE(is_deleted, false) = false 
        AND (line_type = 'ITEM' OR (line_type IS NULL AND item_id IS NOT NULL))
      `,
      [creditNoteId],
    );

    const lines = result.rows;
    if (!lines.length) return;

    let fullyProcessed = true;
    let partiallyProcessed = false;

    for (const line of lines) {
      const qty = Number(line.quantity || 0);
      const returned = Number(line.returned_quantity || 0);
      const cancelled = Number(line.cancelled_quantity || 0);
      const processed = returned + cancelled;

      if (processed > 0) {
        partiallyProcessed = true;
      }

      if (processed < qty) {
        fullyProcessed = false;
      }
    }

    const shipmentStatus = fullyProcessed
      ? "RECEIVED"
      : partiallyProcessed
        ? "PARTIALLY_RECEIVED"
        : "PENDING";

    if (fullyProcessed || partiallyProcessed) {
      await client.query(
        `
        UPDATE credit_notes
        SET shipment_status = $1,
            status = $2,
            updated_at = NOW()
        WHERE id = $3
        `,
        [shipmentStatus, fullyProcessed ? "completed" : "processing", creditNoteId],
      );
    } else {
      // Nothing received: keep the note's own status (a draft stays a draft); only a note
      // that was processing / completed goes back to open. (Every save used to set "open".)
      await client.query(
        `
        UPDATE credit_notes
        SET shipment_status = $1,
            status = CASE WHEN status IN ('processing', 'completed') THEN 'open'::credit_note_status_enum ELSE status END,
            updated_at = NOW()
        WHERE id = $2
        `,
        [shipmentStatus, creditNoteId],
      );
    }
  }

  /**
   * Receipt lines for the open quantity of credit note lines, split by the return
   * allocations: each carries the location, batch, bin, serial and use-by date of the
   * shipment row it returns, so the stock comes back into exactly that batch. Rows already
   * received (in order) are skipped; quantity without an allocation comes back as one line
   * without lot details. Used by Receive and by Receive & Post (which used to send no lot
   * details at all).
   */
  static async buildReceiptLines(
    client: PoolClient,
    companyId: string,
    lines: {
      id: string;
      item_id: string;
      warehouse_id: string | null;
      warehouse_location_id?: string | null;
      quantity: number | string;
      returned_quantity: number | string | null;
      cancelled_quantity?: number | string | null;
      unit_price: number | string | null;
      discount_amount?: number | string | null;
    }[],
  ): Promise<SalesReturnReceiptLineInput[]> {
    if (!lines.length) return [];

    const allocationResult = await client.query<{
      credit_note_line_id: string;
      warehouse_location_id: string | null;
      batch_no: string | null;
      bin_code: string | null;
      serial_no: string | null;
      expiry_date: string | null;
      allocated_quantity: string;
      unit_cost: string | null;
      source_allocation_id: string | null;
      row_id: string;
    }>(
      `
      SELECT credit_note_line_id::text AS credit_note_line_id,
             warehouse_location_id::text AS warehouse_location_id,
             batch_no, bin_code, serial_no,
             TO_CHAR(expiry_date, 'YYYY-MM-DD') AS expiry_date,
             allocated_quantity, unit_cost,
             source_allocation_id::text AS source_allocation_id,
             id::text AS row_id
        FROM inventory_allocations
       WHERE company_id = $1
         AND credit_note_line_id = ANY($2::uuid[])
         AND status = 'ACTIVE'
       ORDER BY created_at, id
      `,
      [companyId, lines.map((l) => l.id)],
    );

    const byLine = new Map<string, typeof allocationResult.rows>();
    for (const row of allocationResult.rows) {
      const list = byLine.get(row.credit_note_line_id) ?? [];
      list.push(row);
      byLine.set(row.credit_note_line_id, list);
    }

    const out: SalesReturnReceiptLineInput[] = [];
    for (const line of lines) {
      const lineQty = Number(line.quantity || 0);
      let doneLeft = Number(line.returned_quantity || 0);
      let open = lineQty - doneLeft - Number(line.cancelled_quantity || 0);
      if (open <= 0.000001) continue;

      const unitPrice = Number(line.unit_price || 0) - Number(line.discount_amount || 0) / (lineQty || 1);
      const base = {
        credit_note_line_id: String(line.id),
        item_id: String(line.item_id),
        warehouse_id: String(line.warehouse_id || ""),
      };

      for (const a of byLine.get(String(line.id)) ?? []) {
        let qty = Number(a.allocated_quantity || 0);
        const skip = Math.min(doneLeft, qty);
        doneLeft -= skip;
        qty -= skip;
        const take = Math.min(qty, open);
        if (take <= 0.000001) continue;
        open -= take;
        out.push({
          ...base,
          line_no: out.length + 1,
          location_id: a.warehouse_location_id || line.warehouse_location_id || null,
          batch_no: a.batch_no || null,
          bin_code: a.bin_code || null,
          // The real serial number (the bin code used to be sent as the serial)
          serial_no: a.serial_no || null,
          expiry_date: a.expiry_date || null,
          quantity: Number(take.toFixed(6)),
          // Cost of the batch being returned
          unit_cost: Number(a.unit_cost || 0) || unitPrice,
          source_allocation_id: a.source_allocation_id || a.row_id,
        });
        if (open <= 0.000001) break;
      }

      if (open > 0.000001) {
        out.push({
          ...base,
          line_no: out.length + 1,
          location_id: line.warehouse_location_id || null,
          quantity: Number(open.toFixed(6)),
          unit_cost: unitPrice,
        });
      }
    }
    return out;
  }

  static async saveLineAllocations(
    client: PoolClient,
    companyId: string,
    creditNoteId: string,
    creditNoteLineId: string,
    itemId: string,
    warehouseId: string,
    allocations: SalesReturnDeAllocationRecord[],
  ): Promise<void> {
    const lineResult = await client.query(
      `
      SELECT
        id,
        quantity,
        COALESCE(returned_quantity, 0) AS returned_quantity
      FROM credit_note_lines
      WHERE id = $1
        AND credit_note_id = $2
        AND company_id = $3
        AND is_deleted = false
      FOR UPDATE
      `,
      [creditNoteLineId, creditNoteId, companyId],
    );

    if (!lineResult.rows.length) {
      throw new Error("Credit note line not found");
    }

    const line = lineResult.rows[0];

    // Stock already received: the receipt used these rows, leave them
    if (Number(line.returned_quantity || 0) > 0) {
      return;
    }

    const lineQuantity = Number(line.quantity || 0);

    await client.query(
      `
      DELETE FROM inventory_allocations
      WHERE credit_note_line_id = $1 
        AND company_id = $2 
        AND inbound_entry_id IS NULL
      `,
      [creditNoteLineId, companyId],
    );

    if (!allocations || !allocations.length) return;

    // Quantity per source shipment row. Rows without a source (typed in by hand, no
    // shipment to return from) are not stored: that quantity is received without lot
    // details.
    const qtyBySource = new Map<string, number>();
    let totalReturnQty = 0;
    for (const allocation of allocations) {
      const qty = allocationQty(allocation);
      if (qty < 0) {
        throw new Error("Return quantity cannot be negative");
      }
      totalReturnQty += qty;
      const source = allocationSource(allocation);
      if (qty > 0 && source) qtyBySource.set(source, (qtyBySource.get(source) ?? 0) + qty);
    }

    if (totalReturnQty > lineQuantity + 0.000001) {
      throw new Error(
        `Return allocation quantity (${totalReturnQty}) exceeds credit note line quantity (${lineQuantity})`,
      );
    }

    const sourceIds = [...qtyBySource.keys()];
    if (!sourceIds.length) return;

    // Source shipment rows (this item and warehouse), locked, in one query. (The old query
    // also read ia.sales_invoice_line_id, a column inventory_allocations doesn't have.)
    const sourceResult = await client.query(
      `
      SELECT
        ia.id::text AS id,
        ia.item_id,
        ia.warehouse_id,
        ia.warehouse_location_id,
        ia.outbound_entry_id,
        ia.sales_order_line_id,
        ia.batch_no,
        ia.bin_code,
        ia.serial_no,
        ia.expiry_date,
        ia.date_received,
        ia.prod_date,
        ia.allocated_quantity,
        ia.unit_cost
      FROM inventory_allocations ia
      WHERE ia.id = ANY($1::uuid[])
        AND ia.company_id = $2
        AND ia.item_id = $3
        AND ia.warehouse_id = $4
        AND ia.credit_note_line_id IS NULL
        AND ia.source_allocation_id IS NULL
        AND ia.status = 'ACTIVE'
      FOR UPDATE
      `,
      [sourceIds, companyId, itemId, warehouseId],
    );
    const sources = new Map(sourceResult.rows.map((r) => [String(r.id), r]));
    for (const sourceId of sourceIds) {
      if (!sources.has(sourceId)) {
        throw new Error(
          `Source sales allocation ${sourceId} not found or is not a valid outbound allocation record`,
        );
      }
    }

    // Already returned from each shipment row by other credit note lines (drafts included,
    // so two notes can't return the same stock), in one query
    const returnedResult = await client.query<{ source_allocation_id: string; returned_quantity: string }>(
      `
      SELECT source_allocation_id::text AS source_allocation_id, COALESCE(SUM(allocated_quantity), 0) AS returned_quantity
        FROM inventory_allocations
       WHERE source_allocation_id = ANY($1::uuid[])
         AND company_id = $2
         AND status = 'ACTIVE'
         AND credit_note_line_id IS NOT NULL
       GROUP BY source_allocation_id
      `,
      [sourceIds, companyId],
    );
    const returnedBySource = new Map(
      returnedResult.rows.map((r) => [r.source_allocation_id, Number(r.returned_quantity || 0)]),
    );

    for (const sourceId of sourceIds) {
      const source = sources.get(sourceId);
      const returnQty = qtyBySource.get(sourceId) ?? 0;
      const availableQty = Number(source.allocated_quantity || 0) - (returnedBySource.get(sourceId) ?? 0);
      if (returnQty > availableQty + 0.000001) {
        const identifier = source.batch_no || source.serial_no || source.bin_code || "selected line";
        throw new Error(
          `Cannot return ${returnQty} units for ${identifier}. Only ${Math.max(0, availableQty)} units remain eligible for return.`,
        );
      }
    }

    // Return rows, one INSERT for all sources. Serial, received and production dates are
    // copied from the shipment row (they used to be stored empty).
    const values: unknown[] = [];
    const rowsSql = sourceIds.map((sourceId) => {
      const source = sources.get(sourceId);
      const returnQty = qtyBySource.get(sourceId) ?? 0;
      const unitCost = Number(source.unit_cost || 0);
      const row = [
        companyId,
        source.outbound_entry_id,
        creditNoteLineId,
        source.id,
        source.sales_order_line_id,
        source.item_id,
        source.warehouse_id,
        source.warehouse_location_id,
        source.batch_no,
        source.bin_code,
        source.serial_no || null,
        source.expiry_date || null,
        source.date_received || null,
        source.prod_date || null,
        returnQty,
        unitCost,
        returnQty * unitCost,
      ];
      const start = values.length;
      values.push(...row);
      const p = (n: number) => `$${start + n}`;
      return `(${p(1)}, ${p(2)}, NULL, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)}, ${p(9)}, ${p(10)}, ${p(11)}, ${p(12)}, ${p(13)}, ${p(14)}, ${p(15)}, ${p(16)}, ${p(17)}, 'FIFO', 'ACTIVE')`;
    });

    await client.query(
      `
      INSERT INTO inventory_allocations (
        company_id,
        outbound_entry_id,
        inbound_entry_id,
        credit_note_line_id,
        source_allocation_id,
        sales_order_line_id,
        item_id,
        warehouse_id,
        warehouse_location_id,
        batch_no,
        bin_code,
        serial_no,
        expiry_date,
        date_received,
        prod_date,
        allocated_quantity,
        unit_cost,
        total_cost,
        allocation_method,
        status
      )
      VALUES ${rowsSql.join(",\n")}
      `,
      values,
    );
  }

  /**
   * List paginated Posted Sales Returns (Credit Notes)
   */
  static async listPaginatedPosted(
    companyId: string,
    params: FetchParams,
  ): Promise<FetchResponse<SalesReturn>> {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const filters = params.filters || {};
    const search =
      typeof params.search === "string" ? params.search.trim() : "";

    const sortBy = params.sortBy;
    const sortOrder =
      params.sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    const offset = (page - 1) * pageSize;

    // Mapping table column keys to DB table columns
    const SORT_FIELDS: Record<string, string> = {
      posting_date: "cn.posting_date",
      credit_note_date: "cn.credit_note_date",
      credit_note_no: "cn.credit_note_no",
      posted_credit_note_no: "cn.posted_credit_note_no",
      sales_invoice: "cn.sales_invoice",
      cust_return_no: "cn.cust_return_no",
      cust_order_no: "cn.cust_order_no",
      current_stage: "cos.name",
      sell_to_cust_no: "cn.customer_no",
      sell_to_cust_name: "cn.customer_name",
      // (there is no billing_address column: the city comes from the note's addresses)
      sell_to_city: "cna.city",
      sale_person: "cn.salesperson",
      currency_code: "c.code",
      net_amount: "cn.subtotal",
      vat_amount: "cn.vat_amount",
      grand_total: "cn.total_amount",
      due_date: "cn.due_date",
      requested_delivery_date: "cn.requested_delivery_date",
      dispatch_date: "cn.dispatch_date",
      delivery_date: "cn.delivery_date",
      shipment_method_code: "sm.name",
    };

    const orderByColumn =
      sortBy && SORT_FIELDS[sortBy]
        ? SORT_FIELDS[sortBy]
        : "cn.posted_credit_note_no";
    const orderDirection = sortOrder === "ASC" ? "ASC" : "DESC";

    const queryValues: (string | number)[] = [companyId];
    const whereClauses = ["cn.company_id = $1", "cn.is_posted = true"];

    if (search) {
      queryValues.push(`%${search}%`);
      const searchParam = `$${queryValues.length}`;
      whereClauses.push(
        ` ( cn.credit_note_no ILIKE ${searchParam} OR 
            cn.posted_credit_note_no ILIKE ${searchParam} OR 
            cn.sales_invoice ILIKE ${searchParam} OR 
            cn.customer_no ILIKE ${searchParam} OR 
            cn.customer_name ILIKE ${searchParam} OR 
            cos.name ILIKE ${searchParam} OR 
            c.code ILIKE ${searchParam} OR 
            sm.name ILIKE ${searchParam} OR 
            cn.salesperson ILIKE ${searchParam} ) `,
      );
    }

    // Dynamic Filter Parsing
    Object.entries(filters).forEach(([colKey, filter]) => {
      if (!filter) return;

      if (filter.value !== undefined && filter.value !== "") {
        if (colKey === "currency_code") {
          queryValues.push(String(filter.value));
          whereClauses.push(`c.code = $${queryValues.length}`);
        } else if (colKey === "current_stage") {
          queryValues.push(String(filter.value));
          whereClauses.push(`cos.name = $${queryValues.length}`);
        } else if (colKey === "status") {
          queryValues.push(String(filter.value));
          whereClauses.push(`cn.status::text = $${queryValues.length}`);
        } else if (colKey === "credit_note_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.credit_note_no ILIKE $${queryValues.length}`);
        } else if (colKey === "posted_credit_note_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(
            `cn.posted_credit_note_no ILIKE $${queryValues.length}`,
          );
        } else if (colKey === "sales_invoice") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.sales_invoice ILIKE $${queryValues.length}`);
        } else if (colKey === "customer_name") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.customer_name ILIKE $${queryValues.length}`);
        } else if (colKey === "cust_return_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.cust_return_no ILIKE $${queryValues.length}`);
        } else if (colKey === "sale_person") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`cn.salesperson ILIKE $${queryValues.length}`);
        }
      }

      // Date & Range Filters
      if (filter.from !== undefined && filter.from !== "") {
        queryValues.push(filter.from);
        const idx = queryValues.length;
        if (colKey === "posting_date")
          whereClauses.push(`cn.posting_date >= $${idx}::date`);
        if (colKey === "credit_note_date")
          whereClauses.push(`cn.credit_note_date >= $${idx}::date`);
        if (colKey === "net_amount")
          whereClauses.push(`cn.subtotal >= $${idx}::numeric`);
      }

      if (filter.to !== undefined && filter.to !== "") {
        queryValues.push(filter.to);
        const idx = queryValues.length;
        if (colKey === "posting_date")
          whereClauses.push(`cn.posting_date <= $${idx}::date`);
        if (colKey === "credit_note_date")
          whereClauses.push(`cn.credit_note_date <= $${idx}::date`);
        if (colKey === "net_amount")
          whereClauses.push(`cn.subtotal <= $${idx}::numeric`);
      }
    });

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    // Shared SQL Join Clause
    const joinSql = `
      FROM credit_notes cn
      
      LEFT JOIN currencies c ON c.id = cn.currency_id
      LEFT JOIN employees e ON (
        e.company_id = cn.company_id AND (
          e.id::text = cn.salesperson OR 
          e.display_name ILIKE cn.salesperson OR
          CONCAT(e.first_name, ' ', e.last_name) ILIKE cn.salesperson
        )
      )
      
      LEFT JOIN shipment_method sm ON sm.id = cn.shipment_method_id
      LEFT JOIN common_order_stages cos ON cos.id = cn.stage_id       
      LEFT JOIN credit_note_addresses cna 
          ON cna.credit_note_id = cn.id 
          AND cna.address_type = 'primary'
      LEFT JOIN credit_note_addresses ship_a 
          ON ship_a.credit_note_id = cn.id 
          AND ship_a.address_type = 'shipping'
    `;

    // Total Count Query
    const countQuery = `SELECT COUNT(DISTINCT cn.id) as total ${joinSql} ${whereSql}`;
    const countResult = await pool.query(countQuery, queryValues);
    const totalRecords = parseInt(countResult.rows[0]?.total || "0", 10);

    // Paginated Record Set Query
    const dataQueryValues = [...queryValues, pageSize, offset];
    const limitIdx = dataQueryValues.length - 1;
    const offsetIdx = dataQueryValues.length;

    const dataQuery = `
      SELECT DISTINCT ON (cn.id, ${orderByColumn})
        cn.id,
        cn.credit_note_no,
        cn.posted_credit_note_no,
        cn.sales_invoice,
        cn.cust_return_no,
        cn.cust_order_no,
        cn.posting_date,
        cn.credit_note_date AS offer_date,
        cn.due_date,
        cn.requested_delivery_date,
        cn.dispatch_date,
        cn.delivery_date,
        cn.subtotal AS net_amount,
        cn.vat_amount AS vat_amount,
        cn.total_amount AS grand_total,
        (cn.finance_charges > 0) AS finance_charges_exists,
        (cn.insurance_charges > 0) AS insurance_charges_exists,
        cn.book_in_phone AS book_in_tel,
        cn.book_in_contact AS comm_book_in_contact,
        cn.book_in_email,
        cn.warehouse_ref_no AS warehouse_booking_ref,
        cn.cust_warehouse_ref_no AS customer_warehouse_ref,
        cn.converted_by AS converted_to_so_by_name,
        
        -- Joined Labels & Classifications
        cos.name AS current_stage,
        cn.customer_no,
        cn.customer_name,
        c.code AS currency_code,
        COALESCE(e.display_name, TRIM(CONCAT(e.first_name, ' ', e.last_name)), cn.salesperson) AS sale_person,
        sm.name AS shipment_method_code,

        -- Primary / Customer Address details
        cna.address_1 AS customer_address,
        cna.address_2 AS customer_address2,
        cna.city AS city,
        cna.county AS county,
        cna.postcode AS post_code,
        cna.country AS country,
        cna.phone AS phone,
        cna.email AS email,

        -- Shipping Address details
        ship_a.address_1 AS ship_to_address,
        ship_a.address_2 AS ship_to_address2,
        ship_a.city AS ship_to_city,
        ship_a.county AS ship_to_county,
        ship_a.postcode AS ship_to_post_code

      ${joinSql}
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderDirection}, cn.id ASC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;

    const dataResult = await pool.query(dataQuery, dataQueryValues);

    return {
      data: dataResult.rows,
      totalRecords,
    };
  }

  /**
   * List posted Sales Invoices that can be selected
   * when creating a Credit Note.
   *
   * This is intentionally separate from SalesOrderService.get()
   * so Credit Note-specific return logic does not affect
   * the Sales Order module.
   */
  static async listSalesInvoicesForReturn({
    companyId,
    customerId,
    search,
    page = 1,
    limit = 10,
  }: ListSalesInvoicesForReturnParams) {
    const offset = (page - 1) * limit;

    const whereConditions: string[] = [
      "so.company_id = $1",
      "so.is_posted = true",
    ];

    const queryParams: unknown[] = [companyId];

    let paramCounter = 2;

    /**
     * Customer filter
     */
    if (customerId) {
      whereConditions.push(`so.customer_id = $${paramCounter}`);

      queryParams.push(customerId);
      paramCounter++;
    }

    /**
     * Search:
     * - Invoice number
     * - Order number
     * - Customer name
     * - Customer number
     */
    if (search) {
      whereConditions.push(`
        (
          so.sales_invoice_no ILIKE $${paramCounter}
          OR so.order_no ILIKE $${paramCounter}
          OR so.customer_name ILIKE $${paramCounter}
          OR so.customer_no ILIKE $${paramCounter}
        )
      `);

      queryParams.push(`%${search}%`);
      paramCounter++;
    }

    const whereClause = whereConditions.join(" AND ");

    /**
     * Count
     */
    const countResult = await pool.query(
      `
        SELECT COUNT(*)::int AS count
        FROM sales_orders so
        WHERE ${whereClause}
      `,
      queryParams,
    );

    const totalRecords = Number(countResult.rows[0]?.count || 0);

    /**
     * Invoice list
     */
    const listResult = await pool.query(
      `
        SELECT
          so.id,

          COALESCE(
            so.posting_date,
            so.order_date
          ) AS posting_date,

          COALESCE(
            so.sales_invoice_no,
            so.order_no
          ) AS sales_invoice_no,

          so.order_no,

          COALESCE(c.code, 'GBP') AS currency_code,

          so.subtotal AS amount,
          so.vat_amount,
          so.total_amount,

          so.customer_id,
          so.customer_no,
          so.customer_name

        FROM sales_orders so

        LEFT JOIN currencies c
          ON c.id = so.currency_id

        WHERE ${whereClause}

        ORDER BY
          so.posting_date DESC NULLS LAST,
          so.created_at DESC

        LIMIT $${paramCounter}
        OFFSET $${paramCounter + 1}
      `,
      [...queryParams, limit, offset],
    );

    return {
      data: listResult.rows,
      pagination: {
        page,
        limit,
        totalRecords,
        totalPages: totalRecords > 0 ? Math.ceil(totalRecords / limit) : 0,
      },
    };
  }

  /**
   * Load a Sales Invoice specifically for Credit Note processing.
   *
   * IMPORTANT:
   * This does NOT modify SalesOrderService.get().
   *
   * It returns:
   *
   * Original Invoice Allocation
   *        ↓
   * Already Returned Quantity
   *        ↓
   * Remaining Returnable Quantity
   */
  static async getSalesInvoiceForReturn(
    companyId: string,
    salesInvoiceId: string,
    /** The credit note being edited: its own lines don't count as already credited. */
    excludeCreditNoteId?: string | null,
  ) {
    const excludeId =
      excludeCreditNoteId && /^[0-9a-f-]{36}$/i.test(excludeCreditNoteId) ? excludeCreditNoteId : null;
    /**
     * ---------------------------------------------------------
     * 1. Load Sales Invoice
     * ---------------------------------------------------------
     */
    const invoiceResult = await pool.query(
      `
        SELECT
          so.*,

          so.sales_invoice_no AS invoice_no,

          pt.name AS payment_terms,
          pm.name AS payment_method,
          sm.name AS shipment_method

        FROM sales_orders so

        LEFT JOIN payment_terms pt
          ON pt.id = so.payment_terms_id

        LEFT JOIN payment_method pm
          ON pm.id = so.payment_method_id

        LEFT JOIN shipment_method sm
          ON sm.id = so.shipment_method_id

        WHERE
          so.id = $1
          AND so.company_id = $2
          AND so.is_posted = true
      `,
      [salesInvoiceId, companyId],
    );

    if (!invoiceResult.rows.length) {
      return null;
    }

    const invoice = invoiceResult.rows[0];

    /**
     * ---------------------------------------------------------
     * 2. Load invoice lines
     * ---------------------------------------------------------
     */
    const linesResult = await pool.query(
      `
        SELECT
          sol.*,

          i.item_code,
          i.name AS item_name,

          gl.code AS account_code,
          gl.name AS account_name,

          w.code AS warehouse_code,
          w.name AS warehouse_name,

          sol.warehouse_location_id AS location_id,

          wl.code AS location_code,
          wl.title AS location_name,

          u.name AS uom_name

        FROM sales_order_lines sol

        LEFT JOIN items i
          ON sol.item_id = i.id
          AND i.company_id = $2

        LEFT JOIN chart_of_accounts gl
          ON sol.gl_account_id = gl.id
          AND gl.company_id = $2

        LEFT JOIN warehouses w
          ON sol.warehouse_id = w.id
          AND w.company_id = $2

        LEFT JOIN warehouse_locations wl
          ON sol.warehouse_id = wl.warehouse_id
          AND sol.warehouse_location_id = wl.id
          AND w.company_id = $2

        LEFT JOIN uoms u
          ON sol.uom_id = u.id
          AND u.company_id = $2

        WHERE
          sol.sales_order_id = $1
          AND sol.is_deleted = false

        ORDER BY sol.line_no
      `,
      [salesInvoiceId, companyId],
    );

    /**
     * ---------------------------------------------------------
     * 3. Load ORIGINAL invoice allocations
     * ---------------------------------------------------------
     */
    const allocationsResult = await pool.query<SalesInvoiceAllocationRow>(
      `
        SELECT
          ia.id,

          ia.source_allocation_id,
          ia.inbound_entry_id,

          ia.sales_order_line_id,
          ia.item_id,

          ia.warehouse_id,

          ia.warehouse_location_id AS location_id,

          wl.title AS location_name,

          ia.allocated_quantity AS quantity,

          ia.batch_no,
          ia.bin_code,
          ia.serial_no,

          TO_CHAR(
            ia.expiry_date,
            'YYYY-MM-DD'
          ) AS expiry_date,

          TO_CHAR(
            COALESCE(ia.date_received, ia.created_at::date),
            'YYYY-MM-DD'
          ) AS date_received,
          TO_CHAR(ia.prod_date, 'YYYY-MM-DD') AS prod_date,

          ia.unit_cost

        FROM inventory_allocations ia

        LEFT JOIN warehouse_locations wl
          ON wl.id = ia.warehouse_location_id

        INNER JOIN sales_order_lines sol
          ON ia.sales_order_line_id = sol.id

        WHERE
          sol.sales_order_id = $1
          AND ia.company_id = $2

          -- Only original outbound allocations
          AND ia.credit_note_line_id IS NULL
          AND ia.source_allocation_id IS NULL

          -- Original sales allocation must be active
          AND ia.status = 'ACTIVE'

        ORDER BY ia.created_at, ia.id
      `,
      [salesInvoiceId, companyId],
    );

    /**
     * ---------------------------------------------------------
     * 4. Load quantities already returned through
     *    POSTED Credit Notes
     * ---------------------------------------------------------
     *
     * IMPORTANT:
     *
     * You must adjust the table/column names below to match
     * your actual Credit Note allocation table.
     *
     * The concept is:
     *
     * original allocation
     *        -
     * posted credit note allocation
     *        =
     * remaining returnable quantity
     *
     */
    // Already returned from THIS invoice's shipment rows by any live credit note (drafts
    // too, so two notes can't return the same stock). It used to read every posted credit
    // note of the company, and to ignore drafts.
    const shipmentRowIds = allocationsResult.rows.map((a) => String(a.id));
    const returnedAllocationsResult = shipmentRowIds.length
      ? await pool.query<ReturnedAllocationRow>(
          `
          SELECT cra.source_allocation_id, COALESCE(SUM(cra.allocated_quantity), 0) AS returned_quantity
            FROM inventory_allocations cra
            JOIN credit_note_lines cnl ON cnl.id = cra.credit_note_line_id
           WHERE cra.company_id = $1
             AND cra.source_allocation_id = ANY($2::uuid[])
             AND cra.status = 'ACTIVE'
             AND COALESCE(cnl.is_deleted, false) = false
             AND ($3::uuid IS NULL OR cnl.credit_note_id <> $3::uuid)
           GROUP BY cra.source_allocation_id
          `,
          [companyId, shipmentRowIds, excludeId],
        )
      : { rows: [] as ReturnedAllocationRow[] };

    // Already credited per invoice line by other live credit notes — for every line,
    // including G/L lines and lines without stock rows
    const creditedResult = await pool.query<{ sales_invoice_line_id: string; credited: string }>(
      `
      SELECT cnl.sales_invoice_line_id::text AS sales_invoice_line_id, COALESCE(SUM(cnl.quantity), 0) AS credited
        FROM credit_note_lines cnl
        JOIN sales_order_lines sol ON sol.id = cnl.sales_invoice_line_id
       WHERE cnl.company_id = $1
         AND sol.sales_order_id = $2
         AND COALESCE(cnl.is_deleted, false) = false
         AND ($3::uuid IS NULL OR cnl.credit_note_id <> $3::uuid)
       GROUP BY cnl.sales_invoice_line_id
      `,
      [companyId, salesInvoiceId, excludeId],
    );
    const creditedByLine = new Map(
      creditedResult.rows.map((r) => [r.sales_invoice_line_id, Number(r.credited || 0)]),
    );

    /**
     * Create quick lookup:
     *
     * source_allocation_id
     *        =>
     * returned quantity
     */
    const returnedByAllocationId = new Map<string, number>();

    for (const row of returnedAllocationsResult.rows) {
      returnedByAllocationId.set(
        String(row.source_allocation_id),
        Number(row.returned_quantity || 0),
      );
    }

    /**
     * ---------------------------------------------------------
     * 5. Map allocations
     * ---------------------------------------------------------
     */
    // const allocationsByLine = new Map<string, any[]>();
    const allocationsByLine = new Map<string, SalesReturnAllocation[]>();

    for (const allocation of allocationsResult.rows) {
      const originalQuantity = Number(allocation.quantity || 0);

      const alreadyReturned = Number(
        returnedByAllocationId.get(String(allocation.id)) || 0,
      );

      const remainingQuantity = Math.max(originalQuantity - alreadyReturned, 0);

      const mappedAllocation = {
        id: allocation.id,

        source_allocation_id: allocation.source_allocation_id || undefined,

        inbound_entry_id: allocation.inbound_entry_id || undefined,

        sales_order_line_id: allocation.sales_order_line_id,

        item_id: allocation.item_id || undefined,

        date_received: allocation.date_received || "",

        prod_date: (allocation as { prod_date?: string }).prod_date || "",

        expiry_date: allocation.expiry_date || "",

        batch_no: allocation.batch_no || "",

        // The real serial number (the bin code used to be shown as the serial)
        serial_no: (allocation as { serial_no?: string }).serial_no || "",

        bin_code: allocation.bin_code || "",

        warehouse_id: allocation.warehouse_id || "",

        location_id: allocation.location_id || "",

        location_name: allocation.location_name || "",

        /**
         * Original invoice allocation
         */
        quantity: originalQuantity,

        /**
         * Already consumed by posted Credit Notes
         */
        returned_quantity: alreadyReturned,

        /**
         * Actual quantity available for this
         * Credit Note
         */
        remaining_quantity: remainingQuantity,

        unit_cost: Number(allocation.unit_cost || 0),
      };

      const lineId = String(allocation.sales_order_line_id);

      const existing = allocationsByLine.get(lineId) || [];

      existing.push(mappedAllocation);

      allocationsByLine.set(lineId, existing);
    }

    /**
     * ---------------------------------------------------------
     * 6. Map lines
     * ---------------------------------------------------------
     */
    const lines = linesResult.rows.map((line) => {
      const lineId = String(line.id);

      const originalAllocations = allocationsByLine.get(lineId) || [];

      const originalQuantity = Number(line.quantity || 0);

      /**
       * Total already returned for this
       * invoice line.
       */
      const returnedQuantity = creditedByLine.get(lineId) ?? 0;

      /**
       * Remaining quantity on the line.
       */
      const remainingQuantity = Math.max(
        originalQuantity - returnedQuantity,
        0,
      );

      /**
       * Only allocations with quantity remaining
       * should normally be selectable.
       */
      // Offered with what is LEFT to return from each batch (it used to be the full
      // original quantity, so saving right after an import asked for too much)
      const availableAllocations = originalAllocations
        .filter((allocation) => Number(allocation.remaining_quantity || 0) > 0)
        .map((allocation) => ({
          ...allocation,
          quantity: Number(allocation.remaining_quantity || 0),
          return_quantity: Number(allocation.remaining_quantity || 0),
        }));

      return {
        ...line,

        /**
         * Original invoice quantity
         */
        quantity: originalQuantity,

        max_invoice_qty: originalQuantity,

        /**
         * Already returned through posted
         * Credit Notes.
         */
        returned_quantity: returnedQuantity,

        /**
         * Remaining quantity that can be
         * returned.
         */
        remaining_quantity: remainingQuantity,

        /**
         * Original allocations are retained
         * for reference.
         */
        original_invoice_allocations: originalAllocations,

        /**
         * Only currently available allocation
         * quantities.
         */
        allocations: availableAllocations,

        initialAllocations: availableAllocations,

        is_allocated: remainingQuantity > 0 && availableAllocations.length > 0,
      };
    });

    /**
     * ---------------------------------------------------------
     * 7. Load addresses
     * ---------------------------------------------------------
     */
    const addressResult = await pool.query(
      `
        SELECT
          id,
          address_type,
          name,
          attention,
          contact_name,
          contact_person,
          phone,
          email,
          address_1,
          address_2,
          city,
          state,
          county,
          postcode,
          country

        FROM sales_order_addresses

        WHERE sales_order_id = $1 AND company_id = $2
      `,
      [salesInvoiceId, companyId],
    );

    /**
     * ---------------------------------------------------------
     * 8. Return Credit Note-specific structure
     * ---------------------------------------------------------
     */
    return {
      order: invoice,

      lines,

      primary_address:
        addressResult.rows.find((x) => x.address_type === "primary") || null,

      billing_address:
        addressResult.rows.find((x) => x.address_type === "billing") || null,

      shipping_address:
        addressResult.rows.find((x) => x.address_type === "shipping") || null,
    };
  }
}
