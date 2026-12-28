// lib/services/purchase-orders/purchase-order.service.ts

import { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { assertInboundTracking } from "@/lib/services/inventory/item-tracking.service";
import { FetchParams, FetchResponse } from "@/types/table";
// import { getCompanyId } from "@/lib/auth/getCompanyId";
import { PurchaseOrderPayloadSchema } from "@/lib/validations/purchase-order.schema";
import {
  PurchaseOrder,
  PurchaseOrderAddress,
  PurchaseOrderLine,
  PurchaseOrderPayload,
  PO_StockAllocationRecord,
} from "@/types/purchase-order";

type POAllocationInput = PO_StockAllocationRecord & {
  tracking_code?: string | null;
  serial_no?: string | null;
  bin_code?: string | null;
};

type PurchaseOrderLineInput = PurchaseOrderPayload["lines"][number] & {
  id?: string;
  allocations?: POAllocationInput[];
  initialAllocations?: POAllocationInput[];
};

type ExistingPurchaseOrderLine = {
  id: string;
  company_id: string;
  purchase_order_id: string;
  line_type: string;
  item_id: string | null;
  gl_account_id: string | null;
  description: string | null;
  warehouse_id: string | null;
  uom_id: string | null;
  quantity: string | number;
  received_quantity: string | number | null;
  cancelled_quantity: string | number | null;
  invoiced_quantity: string | number | null;
  unit_cost: string | number;
  discount_type: string | null;
  discount_value: string | number | null;
  discount_amount: string | number | null;
  vat_percent: string | number | null;
  vat_amount: string | number | null;
  net_amount: string | number;
  gross_amount: string | number;
  line_no: number;
  is_deleted: boolean;
  energy_site_id?: string | null;
};

type ExistingAllocation = {
  id: string;
  status: string;
  allocated_quantity: string | number;
  unit_cost: string | number | null;
  total_cost: string | number | null;
  inbound_entry_id: string | null;
  outbound_entry_id: string | null;
  purchase_invoice_line_id: string | null;
  sales_order_line_id: string | null;
  debit_note_line_id: string | null;
  credit_note_line_id: string | null;
  journal_line_id: string | null;
  source_allocation_id: string | null;
};

const normalizeNullableText = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
};

const sameNullableText = (left: unknown, right: unknown): boolean =>
  normalizeNullableText(left) === normalizeNullableText(right);

const sameNumber = (left: unknown, right: unknown): boolean =>
  Number(left ?? 0) === Number(right ?? 0);

/** Equal to 6 decimals (numeric(18,6) columns vs. values worked out in the browser). */
const nearly = (left: unknown, right: unknown): boolean =>
  Math.abs(Number(left ?? 0) - Number(right ?? 0)) < 0.000001;

/** Must stay identical to the trigram index idx_po_search_trgm. */
const PO_SEARCH_EXPRESSION = `(COALESCE(po.order_no, '') || ' ' || COALESCE(po.supplier_name, '') || ' ' || COALESCE(po.supplier_no, '') || ' ' || COALESCE(po.reference, '') || ' ' || COALESCE(po.previous_code, ''))`;

/** Allocation rows as one comparable text (order-independent). */
function allocationSignature(
  rows: {
    location_id?: unknown;
    warehouse_location_id?: unknown;
    batch_no?: unknown;
    bin_code?: unknown;
    serial_no?: unknown;
    quantity?: unknown;
    allocated_quantity?: unknown;
    date_received?: unknown;
    prod_date?: unknown;
    expiry_date?: unknown;
  }[],
): string {
  const day = (v: unknown) => (v ? String(v).slice(0, 10) : "");
  return rows
    .map((r) =>
      [
        normalizeNullableText(r.location_id ?? r.warehouse_location_id) ?? "",
        normalizeNullableText(r.batch_no) ?? "",
        normalizeNullableText(r.bin_code) ?? "",
        normalizeNullableText(r.serial_no) ?? "",
        Number(r.quantity ?? r.allocated_quantity ?? 0).toFixed(6),
        day(r.date_received),
        day(r.prod_date),
        day(r.expiry_date),
      ].join("|"),
    )
    .sort()
    .join("~");
}

const getTrackingCode = (allocation: POAllocationInput): string | null => {
  const value =
    allocation.tracking_code?.trim() ||
    allocation.serial_no?.trim() ||
    allocation.bin_code?.trim() ||
    "";

  return value || null;
};

/* ------------------------------------------------------------ energy site link */

let poLineSiteColumnReady = false;

/**
 * purchase_order_lines.energy_site_id links a line to an energy site (Energy > Sites).
 * Also added by scripts/sql/2026-12-16_po_line_energy_site.sql; checked here (cheaply,
 * without locking the table) so the screen works before that script has been run.
 */
async function ensurePoLineSiteColumn(db: Pick<PoolClient, "query"> = pool): Promise<void> {
  if (poLineSiteColumnReady) return;
  const { rows } = await db.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'purchase_order_lines' AND column_name = 'energy_site_id'`,
  );
  if (!rows.length) {
    await db.query(`ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS energy_site_id uuid`);
  }
  poLineSiteColumnReady = true;
}

export class PurchaseOrderService {
  static async list(companyId: string): Promise<PurchaseOrder[]> {
    const result = await pool.query(
      `
      SELECT po.*, p.name AS supplier_name
      FROM purchase_orders po
      LEFT JOIN parties p ON p.id = po.supplier_id
      WHERE po.company_id = $1 AND po.status <> 'completed'
      ORDER BY po.created_at DESC
      `,
      [companyId],
    );
    return result.rows;
  }

  // Insert / Update inside lib/services/purchase-orders/purchase-order.service.ts

  static async listPaginated(
    companyId: string,
    params: FetchParams,
    /** Optional party filter (customer / supplier id), e.g. from a party card. */
    partyId?: string | null,
  ): Promise<FetchResponse<PurchaseOrder>> {
    // const {
    //   page = 1,
    //   pageSize = 20,
    //   filters = {},
    //   sortBy,
    //   sortOrder = "DESC",
    // } = params;

    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));

    const filters = params.filters || {};

    const search =
      typeof params.search === "string" ? params.search.trim() : "";

    const sortBy = params.sortBy;
    const sortOrder =
      params.sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    const offset = (page - 1) * pageSize;

    const SORT_FIELDS: Record<string, string> = {
      invoice_date: "po.invoice_date",
      order_date: "po.order_date",
      order_no: "po.order_no",
      reference: "po.reference",
      previous_code: "po.previous_code",
      current_stage: "cos.name",
      supplier_no: "po.supplier_no",
      supplier_name: "po.supplier_name",
      city: "poa.city",
      purchaser: "po.purchaser",
      currency: "c.code",
      net_amount: "po.net_amount",
      vat_amount: "po.vat_amount",
      total_amount: "po.total_amount",
      due_date: "po.due_date",
      req_receipt_date: "po.req_receipt_date",
      receipt_date: "po.receipt_date",
      shipping_agent: "po.shipping_agent",
      shipment_method: "sm.name",
    };

    const orderByColumn =
      sortBy && SORT_FIELDS[sortBy] ? SORT_FIELDS[sortBy] : "po.order_no";
    const orderDirection = sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    // console.log('orderByColumn === ',orderByColumn);
    // console.log('orderDirection === ',orderDirection);

    const queryValues: (string | number)[] = [companyId];
    // Same conditions as the partial indexes idx_po_open_listing / idx_po_open_order_date
    // (scripts/sql/2026-12-23_purchase_order_performance.sql), so Postgres can use them.
    const whereClauses: string[] = [
      "po.company_id = $1",
      "po.status <> 'completed'",
      "po.is_invoiced = false",
    ];

    if (
      partyId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(partyId)
    ) {
      queryValues.push(partyId);
      whereClauses.push(`po.supplier_id = $${queryValues.length}`);
    }

    /* -------------------------------------------------------------------- */
    /* Global search */
    /* -------------------------------------------------------------------- */
    if (search) {
      queryValues.push(`%${search}%`);
      const searchParam = `$${queryValues.length}`;
      // One expression, identical to the trigram index idx_po_search_trgm, so "contains"
      // search uses the index. Stage, currency and shipment method have column filters.
      whereClauses.push(`${PO_SEARCH_EXPRESSION} ILIKE ${searchParam}`);
    }

    // Dynamic Filters
    Object.entries(filters).forEach(([colKey, filter]) => {
      if (!filter) return;

      if (filter.value !== undefined && filter.value !== "") {
        if (colKey === "currency") {
          queryValues.push(String(filter.value));
          whereClauses.push(`c.code = $${queryValues.length}`);
        } else if (colKey === "current_stage" || colKey === "stage_name") {
          queryValues.push(String(filter.value));
          whereClauses.push(`cos.name ILIKE $${queryValues.length}`);
        } else if (colKey === "status") {
          // 2. FIX: Cast po.status to text when filtering by status
          queryValues.push(String(filter.value));
          whereClauses.push(`po.status::text = $${queryValues.length}`);
        } else if (colKey === "order_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`po.order_no ILIKE $${queryValues.length}`);
        } else if (colKey === "supplier_name") {
          // The supplier's name is stored on the order (no join needed)
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`po.supplier_name ILIKE $${queryValues.length}`);
        }
      }

      if (filter.from !== undefined && filter.from !== "") {
        queryValues.push(filter.from);
        const idx = queryValues.length;
        if (colKey === "order_date")
          whereClauses.push(`po.order_date >= $${idx}::date`);
        if (colKey === "invoice_date")
          whereClauses.push(`po.invoice_date >= $${idx}::date`);
        if (colKey === "net_amount")
          whereClauses.push(`po.net_amount >= $${idx}::numeric`);
      }

      if (filter.to !== undefined && filter.to !== "") {
        queryValues.push(filter.to);
        const idx = queryValues.length;
        if (colKey === "order_date")
          whereClauses.push(`po.order_date <= $${idx}::date`);
        if (colKey === "invoice_date")
          whereClauses.push(`po.invoice_date <= $${idx}::date`);
        if (colKey === "net_amount")
          whereClauses.push(`po.net_amount <= $${idx}::numeric`);
      }
    });

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    // Joins used by filters / sorting. Addresses are looked up per row (LATERAL, LIMIT 1),
    // so an order never appears twice and no DISTINCT is needed.
    const joinSql = `
      FROM purchase_orders po
      LEFT JOIN currencies c ON c.id = po.currency_id
      LEFT JOIN shipment_method sm ON sm.id = po.shipment_method_id
      LEFT JOIN common_order_stages cos ON cos.id = po.stage_id
      LEFT JOIN LATERAL (
        SELECT a.address_1, a.address_2, a.city, a.county, a.postcode, a.country, a.phone, a.email
          FROM purchase_order_addresses a
         WHERE a.purchase_order_id = po.id AND a.address_type = 'primary'
         LIMIT 1
      ) poa ON true
      LEFT JOIN LATERAL (
        SELECT a.address_1, a.address_2, a.city, a.county, a.postcode
          FROM purchase_order_addresses a
         WHERE a.purchase_order_id = po.id AND a.address_type = 'shipping'
         LIMIT 1
      ) ship_a ON true
    `;

    // One query: the page of rows and the total (window count) together
    const dataQueryValues = [...queryValues, pageSize, offset];
    const limitIdx = dataQueryValues.length - 1;
    const offsetIdx = dataQueryValues.length;

    const dataQuery = `
      SELECT
        po.*,
        c.code AS currency,
        cos.name AS current_stage,
        sm.name AS shipment_method,

        poa.address_1 AS supplier_address,
        poa.address_2 AS supplier_address2,
        poa.city AS city,
        poa.county AS county,
        poa.postcode AS post_code,
        poa.country AS country,
        poa.phone AS phone,
        poa.email AS email,

        ship_a.address_1 AS ship_to_address,
        ship_a.address_2 AS ship_to_address2,
        ship_a.city AS ship_to_city,
        ship_a.county AS ship_to_county,
        ship_a.postcode AS ship_to_post_code,

        COUNT(*) OVER() AS total_records
      ${joinSql}
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderDirection} NULLS LAST, po.id ${orderDirection}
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

  // p.name AS supplier_name,
  // LEFT JOIN parties p ON p.id = po.supplier_id

  static async get(companyId: string, id: string) {
    await ensurePoLineSiteColumn();
    const orderResult = await pool.query(
      `
      SELECT po.*,      
        pt.name AS payment_terms,
        pm.name AS payment_method,
        sm.name AS shipment_method
      FROM purchase_orders po
      LEFT JOIN payment_terms pt ON pt.id=po.payment_terms_id
      LEFT JOIN payment_method pm ON pm.id=po.payment_method_id
      LEFT JOIN shipment_method sm ON sm.id=po.shipment_method_id
      WHERE po.id = $1 AND po.company_id = $2
      `,
      [id, companyId],
    );

    if (!orderResult.rows.length) return null;

    // Fetch PO Lines with standard UI components metadata
    // Lines, allocations and addresses are independent: load them in parallel
    const linesPromise = pool.query(
      `
      SELECT 
        pol.*, 
        (pol.quantity - COALESCE(pol.received_quantity, 0)) AS remaining_quantity,
        
        i.item_code,
        i.name AS item_name,        
        COALESCE(i.tracking_type, 'NONE') AS tracking_type,

        gl.code AS account_code,
        gl.name AS account_name,        

        w.code AS warehouse_code,
        w.name AS warehouse_name,

        pol.warehouse_location_id AS location_id,
        wl.code AS location_code,
        wl.title AS location_name,

        u.name AS uom_name,

        es.site_no AS energy_site_no,
        (to_jsonb(es)->>'client_site_no') AS energy_client_site_no

      FROM purchase_order_lines pol
      LEFT JOIN items i ON pol.item_id = i.id AND i.company_id = $2
      LEFT JOIN chart_of_accounts gl ON pol.gl_account_id = gl.id AND gl.company_id = $2
      LEFT JOIN warehouses w ON pol.warehouse_id = w.id AND w.company_id = $2
      LEFT JOIN warehouse_locations wl ON pol.warehouse_id = wl.warehouse_id AND pol.warehouse_location_id = wl.id AND w.company_id = $2
      LEFT JOIN uoms u ON pol.uom_id = u.id AND u.company_id = $2
      LEFT JOIN energy_sites es ON es.id = pol.energy_site_id AND es.company_id = $2

      WHERE pol.purchase_order_id = $1 AND pol.is_deleted = false
      ORDER BY pol.line_no
      `,
      [id, companyId],
    );

    // 🌟 FIX: Join with purchase_order_lines to look up by PO ID and select correct columns
    const allocationsPromise = pool.query(
      `
      SELECT
          ia.id,
          ia.purchase_order_line_id,
          ia.item_id,
          ia.warehouse_id,
          ia.warehouse_location_id AS location_id,
          wl.title AS location_name,
          ia.allocated_quantity AS quantity,
          ia.batch_no,
          ia.bin_code,
          ia.serial_no,
          TO_CHAR(ia.expiry_date,'YYYY-MM-DD') AS expiry_date,
          TO_CHAR(ia.date_received,'YYYY-MM-DD') AS date_received,
          TO_CHAR(ia.prod_date,'YYYY-MM-DD') AS prod_date
      FROM inventory_allocations ia
      LEFT JOIN warehouse_locations wl ON wl.id = ia.warehouse_location_id
      INNER JOIN purchase_order_lines pol ON ia.purchase_order_line_id = pol.id
      WHERE pol.purchase_order_id = $1 AND ia.company_id = $2 AND ia.status = 'ACTIVE' AND ia.source_allocation_id IS NULL
      AND ia.sales_order_line_id IS NULL ORDER BY ia.created_at, ia.id;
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
        FROM purchase_order_addresses
        WHERE purchase_order_id=$1`,
      [id],
    );

    const [linesResult, allocationsResult, addressResult] = await Promise.all([linesPromise, allocationsPromise, addressPromise]);

    // Map the accurate database properties to your frontend modal structures safely
    const linesWithAllocations = linesResult.rows.map((line) => {
      const lineAllocations = allocationsResult.rows
        .filter((alloc) => alloc.purchase_order_line_id === line.id)
        .map((alloc) => ({
          date_received: alloc.date_received || "",
          prod_date: alloc.prod_date || "", // Set to blank string since it is not saved on this table
          expiry_date: alloc.expiry_date || "",
          batch_no: alloc.batch_no || "",
          serial_no: alloc.serial_no || "",
          bin_code: alloc.bin_code || "",

          location_id: alloc.location_id || "",
          location_name: alloc.location_name || "",
          quantity: Number(alloc.quantity) || 0,
        }));

      return {
        ...line,
        allocations: lineAllocations,
        initialAllocations: lineAllocations,
        is_allocated:
          lineAllocations.length > 0 &&
          lineAllocations.reduce((sum, a) => sum + a.quantity, 0) ===
            Number(line.quantity),
      };
    });

    return {
      order: orderResult.rows[0],
      lines: linesWithAllocations,
      primary_address:
        addressResult.rows.find((x) => x.address_type === "primary") || null,
      billing_address:
        addressResult.rows.find((x) => x.address_type === "billing") || null,
      shipping_address:
        addressResult.rows.find((x) => x.address_type === "shipping") || null,
    };
  }

  static async create(
    companyId: string,
    rawPayload: unknown,
  ): Promise<PurchaseOrder> {
    const payload = PurchaseOrderPayloadSchema.parse(
      rawPayload,
    ) as PurchaseOrderPayload;
    await ensurePoLineSiteColumn();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const order = payload.order;

      const seqResult = await client.query(
        `SELECT get_next_sequence($1, $2) AS code`,
        [companyId, "purchase_order"],
      );
      const orderNo = seqResult.rows[0].code;

      const supplierResult = await client.query(
        `SELECT id FROM parties WHERE id = $1 AND company_id = $2`,
        [order.supplier_id, companyId],
      );
      if (!supplierResult.rows.length) throw new Error("Supplier not found");

      const supplierPostingGroupId =
        order.supplier_posting_group_id ||
        order.purchase_posting_group_id ||
        null;

      const vatBusinessPostingGroupId =
        order.vat_business_posting_group_id || null;

      const orderResult = await client.query(
        `
          INSERT INTO purchase_orders (
            company_id,
            order_no,

            supplier_id,
            supplier_no,
            supplier_name,

            pay_to_supplier_id,
            pay_to_supplier_no,
            pay_to_supplier_name,

            purchaser,
            consignment_no,
            supp_order_no,
            link_to_so_no,

            currency_id,
            exchange_rate,

            order_date,
            req_receipt_date,
            receipt_date,
            expected_date,
            invoice_date,
            due_date,

            reference,

            payable_bank,
            payable_bank_id,

            payment_terms_id,
            payment_method_id,

            previous_code,
            link_to_cust,
            deduct_from_rebate,

            contact,
            book_in_phone,
            book_in_contact,
            book_in_email,

            shipment_method_id,
            shipping_agent,
            shipment_ref_no,
            warehouse_ref_no,

            reason,
            linked_po,

            notes,
            internal_notes,

            subtotal,
            tax_amount,
            total_amount,

            status,
            anonymous_supplier,

            supplier_posting_group_id,
            vat_business_posting_group_id,

            created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 
        $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,$31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, NOW()
        )
        RETURNING *;
        `,
        [
          companyId, // $1
          orderNo, // $2

          order.supplier_id, // $3
          order.supplier_no, // $4
          order.supplier_name, // $5

          order.pay_to_supplier_id, // $6
          order.pay_to_supplier_no, // $7
          order.pay_to_supplier_name, // $8

          order.purchaser, // $9
          order.consignment_no, // $10
          order.supp_order_no, // $11
          order.link_to_so_no, // $12

          order.currency_id, // $13
          order.exchange_rate, // $14

          order.order_date || null, // $15
          order.req_receipt_date || null, // $16
          order.receipt_date || null, // $17
          order.expected_date || null, // $18
          order.invoice_date?.trim() ? order.invoice_date : null, // $19
          order.due_date || null, // $20

          order.reference, // $21

          order.payable_bank, // $22
          order.payable_bank_id, // $23

          order.payment_terms_id, // $24
          order.payment_method_id, // $25

          order.previous_code, // $26
          order.link_to_cust, // $27
          order.deduct_from_rebate || false, // $28

          order.contact, // $29
          order.book_in_phone, // $30
          order.book_in_contact, // $31
          order.book_in_email, // $32

          order.shipment_method_id, // $33
          order.shipping_agent, // $34
          order.shipment_ref_no, // $35
          order.warehouse_ref_no, // $36

          order.reason, // $37
          order.linked_po, // $38

          order.notes, // $39
          order.internal_notes, // $40

          order.subtotal, // $41
          order.tax_amount, // $42
          order.total_amount, // $43

          order.status, // $44
          order.anonymous_supplier, // $45

          supplierPostingGroupId, // $46
          vatBusinessPostingGroupId, // $47
        ],
      );

      const createdOrder = orderResult.rows[0];
      let lineNo = 10000;

      for (const line of payload.lines) {
        // 1. Convert all explicit 'null' values inside the Zod line object into standard 'undefined'
        const entriesWithUndefined = Object.entries(line).map(
          ([key, value]) => [key, value === null ? undefined : value],
        );

        // 2. Re-assemble into a valid database PurchaseOrderLine instance
        const sanitizedLine = Object.fromEntries(
          entriesWithUndefined,
        ) as PurchaseOrderLine;

        // This will now compile cleanly without matching type errors
        const purchaseOrderLineId = await this.insertLine(
          client,
          companyId,
          createdOrder.id,
          sanitizedLine,
          lineNo,
        );

        if (line.line_type === "ITEM" && line.item_id) {
          const allocations = line.allocations ?? line.initialAllocations;

          if (allocations !== undefined) {
            await this.saveLineAllocations(
              client,
              companyId,
              createdOrder.id,
              purchaseOrderLineId,
              line.item_id,
              line.warehouse_id || null,
              allocations,
            );
          }
        }

        lineNo += 10000;
      }

      if (payload.primary_address) {
        await this.insertAddress(
          client,
          createdOrder.id,
          payload.primary_address,
          companyId,
        );
      }

      if (payload.billing_address) {
        await this.insertAddress(
          client,
          createdOrder.id,
          payload.billing_address,
          companyId,
        );
      }
      if (payload.shipping_address) {
        await this.insertAddress(
          client,
          createdOrder.id,
          payload.shipping_address,
          companyId,
        );
      }

      await client.query("COMMIT");
      return createdOrder;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  static async update(
    client: PoolClient,
    companyId: string,
    id: string,
    rawPayload: unknown,
  ): Promise<
    { id: string; item_id: string; warehouse_id: string; line_no: number }[]
  > {
    const payload = PurchaseOrderPayloadSchema.parse(
      rawPayload,
    ) as PurchaseOrderPayload;

    const order = payload.order;
    const incomingLines = payload.lines as PurchaseOrderLineInput[];

    await ensurePoLineSiteColumn(client);

    // 1. Lock and validate the PO header.
    const existingOrderResult = await client.query<{
      id: string;
      status: string;
      is_posted: boolean;
    }>(
      `
      SELECT id, status, is_posted
      FROM purchase_orders
      WHERE id = $1
        AND company_id = $2
      FOR UPDATE
    `,
      [id, companyId],
    );

    const existingOrder = existingOrderResult.rows[0];

    if (!existingOrder) {
      throw new Error("Purchase order not found");
    }

    if (existingOrder.is_posted === true || existingOrder.status === "posted") {
      throw new Error("Posted purchase order cannot be modified");
    }

    // 2. Validate the supplier belongs to this company.
    const supplierResult = await client.query(
      `
      SELECT id
      FROM parties
      WHERE id = $1
        AND company_id = $2
    `,
      [order.supplier_id, companyId],
    );

    if (!supplierResult.rows.length) {
      throw new Error("Supplier not found");
    }

    // 3. Lock every active PO line.
    const existingLinesResult = await client.query<ExistingPurchaseOrderLine>(
      `
        SELECT
          id,
          company_id,
          purchase_order_id,
          line_type,
          item_id,
          gl_account_id,
          description,
          warehouse_id,
          uom_id,
          quantity,
          received_quantity,
          cancelled_quantity,
          invoiced_quantity,
          unit_cost,
          discount_type,
          discount_value,
          discount_amount,
          vat_percent,
          vat_amount,
          net_amount,
          gross_amount,
          line_no,
          is_deleted,
          energy_site_id
        FROM purchase_order_lines
        WHERE purchase_order_id = $1
          AND company_id = $2
          AND is_deleted = false
        ORDER BY line_no
        FOR UPDATE
      `,
      [id, companyId],
    );

    const existingLines = existingLinesResult.rows;
    const existingLineMap = new Map(
      existingLines.map((line) => [line.id, line]),
    );

    // Current draft allocations of every line in one query, to skip unchanged ones on save
    const existingAllocationSignatures = new Map<string, string>();
    if (existingLines.length) {
      const allocationRows = await client.query<{
        purchase_order_line_id: string;
        warehouse_location_id: string | null;
        batch_no: string | null;
        bin_code: string | null;
        serial_no: string | null;
        allocated_quantity: string;
        date_received: string | null;
        prod_date: string | null;
        expiry_date: string | null;
      }>(
        `
        SELECT purchase_order_line_id::text AS purchase_order_line_id, warehouse_location_id, batch_no, bin_code, serial_no,
               allocated_quantity,
               TO_CHAR(date_received, 'YYYY-MM-DD') AS date_received,
               TO_CHAR(prod_date, 'YYYY-MM-DD') AS prod_date,
               TO_CHAR(expiry_date, 'YYYY-MM-DD') AS expiry_date
          FROM inventory_allocations
         WHERE company_id = $1
           AND purchase_order_line_id = ANY($2::uuid[])
           AND status = 'ACTIVE'
           AND source_allocation_id IS NULL
           AND sales_order_line_id IS NULL
        `,
        [companyId, existingLines.map((l) => l.id)],
      );
      const byLine = new Map<string, typeof allocationRows.rows>();
      for (const row of allocationRows.rows) {
        const list = byLine.get(row.purchase_order_line_id) ?? [];
        list.push(row);
        byLine.set(row.purchase_order_line_id, list);
      }
      for (const line of existingLines) {
        existingAllocationSignatures.set(String(line.id), allocationSignature(byLine.get(String(line.id)) ?? []));
      }
    }

    // 4. Reject duplicate submitted line IDs.
    const incomingLineIds = incomingLines
      .map((line) => line.id)
      .filter((lineId): lineId is string => Boolean(lineId));

    if (new Set(incomingLineIds).size !== incomingLineIds.length) {
      throw new Error("Duplicate purchase order line IDs submitted");
    }

    // 5. Every submitted ID must belong to this active PO.
    for (const lineId of incomingLineIds) {
      if (!existingLineMap.has(lineId)) {
        throw new Error(
          `Purchase order line ${lineId} does not belong to this order or is deleted`,
        );
      }
    }

    // 6. Update PO header.
    const supplierPostingGroupId =
      order.supplier_posting_group_id ||
      order.purchase_posting_group_id ||
      null;

    const vatBusinessPostingGroupId =
      order.vat_business_posting_group_id || null;

    const headerUpdateResult = await client.query(
      `
      UPDATE purchase_orders
      SET
        supplier_id = $1,
        supplier_no = $2,
        supplier_name = $3,

        pay_to_supplier_id = $4,
        pay_to_supplier_no = $5,
        pay_to_supplier_name = $6,

        purchaser = $7,
        consignment_no = $8,
        supp_order_no = $9,
        link_to_so_no = $10,

        currency_id = $11,
        exchange_rate = $12,

        order_date = $13,
        req_receipt_date = $14,
        receipt_date = $15,
        expected_date = $16,
        invoice_date = $17,
        due_date = $18,

        reference = $19,

        payable_bank = $20,
        payable_bank_id = $21,

        payment_terms_id = $22,
        payment_method_id = $23,

        previous_code = $24,
        link_to_cust = $25,
        deduct_from_rebate = $26,

        contact = $27,
        book_in_phone = $28,
        book_in_contact = $29,
        book_in_email = $30,

        shipment_method_id = $31,
        shipping_agent = $32,
        shipment_ref_no = $33,
        warehouse_ref_no = $34,

        reason = $35,
        linked_po = $36,

        notes = $37,
        internal_notes = $38,

        subtotal = $39,
        tax_amount = $40,
        total_amount = $41,

        anonymous_supplier = $42,

        supplier_posting_group_id = $43,
        vat_business_posting_group_id = $44,

        updated_at = NOW()

      WHERE id = $45
        AND company_id = $46
    `,
      [
        order.supplier_id,
        order.supplier_no,
        order.supplier_name,

        order.pay_to_supplier_id,
        order.pay_to_supplier_no,
        order.pay_to_supplier_name,

        order.purchaser,
        order.consignment_no,
        order.supp_order_no,
        order.link_to_so_no,

        order.currency_id,
        order.exchange_rate,

        order.order_date || null,
        order.req_receipt_date || null,
        order.receipt_date || null,
        order.expected_date || null,
        order.invoice_date?.trim() ? order.invoice_date : null,
        order.due_date || null,

        order.reference,

        order.payable_bank,
        order.payable_bank_id,

        order.payment_terms_id,
        order.payment_method_id,

        order.previous_code,
        order.link_to_cust,
        order.deduct_from_rebate || false,

        order.contact,
        order.book_in_phone,
        order.book_in_contact,
        order.book_in_email,

        order.shipment_method_id,
        order.shipping_agent,
        order.shipment_ref_no,
        order.warehouse_ref_no,

        order.reason,
        order.linked_po,

        order.notes,
        order.internal_notes,

        order.subtotal,
        order.tax_amount,
        order.total_amount,

        order.anonymous_supplier,

        supplierPostingGroupId,
        vatBusinessPostingGroupId,

        id,
        companyId,
      ],
    );

    if (!headerUpdateResult.rowCount) {
      throw new Error("Purchase order header update failed");
    }

    // 7. Soft-delete omitted lines only when they have no history.
    for (const existingLine of existingLines) {
      if (incomingLineIds.includes(existingLine.id)) continue;

      const receivedQty = Number(existingLine.received_quantity || 0);
      const cancelledQty = Number(existingLine.cancelled_quantity || 0);
      const invoicedQty = Number(existingLine.invoiced_quantity || 0);

      if (receivedQty > 0 || cancelledQty > 0 || invoicedQty > 0) {
        throw new Error(
          `Cannot remove PO line ${existingLine.line_no}: it has received, cancelled, or invoiced quantity`,
        );
      }

      const dependencyResult = await client.query<{
        has_receipts: boolean;
        has_grni: boolean;
      }>(
        `
        SELECT
          EXISTS (
            SELECT 1
            FROM purchase_receipt_lines
            WHERE purchase_order_line_id = $1
              AND company_id = $2
          ) AS has_receipts,

          EXISTS (
            SELECT 1
            FROM grni_entries
            WHERE purchase_order_line_id = $1
              AND company_id = $2
          ) AS has_grni
      `,
        [existingLine.id, companyId],
      );

      const dependencies = dependencyResult.rows[0];

      if (dependencies?.has_receipts || dependencies?.has_grni) {
        throw new Error(
          `Cannot remove PO line ${existingLine.line_no}: receipt or GRNI history exists`,
        );
      }

      // Lock all existing allocations before deciding whether they are removable.
      const allocationsResult = await client.query<ExistingAllocation>(
        `
          SELECT
            id,
            status,
            allocated_quantity,
            unit_cost,
            total_cost,
            inbound_entry_id,
            outbound_entry_id,
            purchase_invoice_line_id,
            sales_order_line_id,
            debit_note_line_id,
            credit_note_line_id,
            journal_line_id,
            source_allocation_id
          FROM inventory_allocations
          WHERE purchase_order_line_id = $1
            AND company_id = $2
          FOR UPDATE
        `,
        [existingLine.id, companyId],
      );

      for (const allocation of allocationsResult.rows) {
        const hasReferences =
          allocation.inbound_entry_id !== null ||
          allocation.outbound_entry_id !== null ||
          allocation.purchase_invoice_line_id !== null ||
          allocation.sales_order_line_id !== null ||
          allocation.debit_note_line_id !== null ||
          allocation.credit_note_line_id !== null ||
          allocation.journal_line_id !== null ||
          allocation.source_allocation_id !== null;

        if (
          allocation.status !== "ACTIVE" ||
          hasReferences ||
          Number(allocation.unit_cost || 0) !== 0 ||
          Number(allocation.total_cost || 0) !== 0
        ) {
          throw new Error(
            `Cannot remove PO line ${existingLine.line_no}: allocation history or valued allocation exists`,
          );
        }
      }

      // Delete only verified, unused draft allocations.
      if (allocationsResult.rows.length > 0) {
        await client.query(
          `
          DELETE FROM inventory_allocations
          WHERE purchase_order_line_id = $1
            AND company_id = $2
            AND status = 'ACTIVE'
            AND inbound_entry_id IS NULL
            AND outbound_entry_id IS NULL
            AND purchase_invoice_line_id IS NULL
            AND sales_order_line_id IS NULL
            AND debit_note_line_id IS NULL
            AND credit_note_line_id IS NULL
            AND journal_line_id IS NULL
            AND source_allocation_id IS NULL
            AND COALESCE(unit_cost, 0) = 0
            AND COALESCE(total_cost, 0) = 0
        `,
          [existingLine.id, companyId],
        );
      }

      const deleteLineResult = await client.query(
        `
        UPDATE purchase_order_lines
        SET
          is_deleted = true,
          updated_at = NOW()
        WHERE id = $1
          AND purchase_order_id = $2
          AND company_id = $3
          AND is_deleted = false
      `,
        [existingLine.id, id, companyId],
      );

      if (!deleteLineResult.rowCount) {
        throw new Error(
          `Failed to soft-delete PO line ${existingLine.line_no}`,
        );
      }
    }

    // 8. Insert or update submitted lines.
    // let lineNo = 10000;

    const usedLineNumbers = new Set(
      existingLines.map((line) => Number(line.line_no)),
    );

    const maxExistingLineNo = Math.max(0, ...usedLineNumbers);

    let nextLineNo = Math.ceil((maxExistingLineNo + 1) / 10000) * 10000;

    const getNextLineNo = (): number => {
      while (usedLineNumbers.has(nextLineNo)) {
        nextLineNo += 10000;
      }

      const assignedLineNo = nextLineNo;

      usedLineNumbers.add(assignedLineNo);
      nextLineNo += 10000;

      return assignedLineNo;
    };

    // Lines whose stored values already match (no UPDATE needed)
    const unchangedLineIds = new Set<string>();

    for (const line of incomingLines) {
      let purchaseOrderLineId: string;
      let isExistingLine = false;

      const existingLine = line.id ? existingLineMap.get(line.id) : undefined;

      // Existing lines retain their original number.
      // New lines receive the next unused number.
      const assignedLineNo = existingLine
        ? existingLine.line_no
        : getNextLineNo();

      if (line.id) {
        // const existingLine = existingLineMap.get(line.id);

        if (!existingLine) {
          throw new Error(`PO line ${line.id} was not found`);
        }

        const receivedQty = Number(existingLine.received_quantity || 0);
        const cancelledQty = Number(existingLine.cancelled_quantity || 0);
        const invoicedQty = Number(existingLine.invoiced_quantity || 0);

        const hasHistoricalQuantity =
          receivedQty > 0 || cancelledQty > 0 || invoicedQty > 0;

        if (hasHistoricalQuantity) {
          // Historical lines must not have their commercial details rewritten.
          const unchanged =
            sameNullableText(existingLine.line_type, line.line_type) &&
            sameNullableText(existingLine.item_id, line.item_id) &&
            sameNullableText(existingLine.gl_account_id, line.gl_account_id) &&
            sameNullableText(existingLine.description, line.description) &&
            sameNullableText(existingLine.warehouse_id, line.warehouse_id) &&
            sameNullableText(existingLine.uom_id, line.uom_id) &&
            sameNumber(existingLine.quantity, line.quantity) &&
            sameNumber(existingLine.unit_cost, line.unit_cost) &&
            sameNullableText(existingLine.discount_type, line.discount_type) &&
            sameNumber(existingLine.discount_value, line.discount_value) &&
            sameNumber(existingLine.discount_amount, line.discount_amount) &&
            sameNumber(existingLine.vat_percent, line.vat_percent) &&
            sameNumber(existingLine.vat_amount, line.vat_amount) &&
            sameNumber(existingLine.net_amount, line.net_amount) &&
            sameNumber(existingLine.gross_amount, line.gross_amount);

          if (!unchanged) {
            throw new Error(
              `Cannot modify commercial details of PO line ${existingLine.line_no}: receipt, cancellation, or invoice history exists`,
            );
          }

          // Keep the original line number and historical line values.
          purchaseOrderLineId = existingLine.id;
          isExistingLine = true;
        } else {
          const itemChanged = !sameNullableText(
            existingLine.item_id,
            line.item_id,
          );

          const warehouseChanged = !sameNullableText(
            existingLine.warehouse_id,
            line.warehouse_id,
          );

          const lineTypeChanged = !sameNullableText(
            existingLine.line_type,
            line.line_type,
          );

          const allocationsProvided =
            line.allocations !== undefined ||
            line.initialAllocations !== undefined;

          // Do not permit an item/warehouse change without an explicit
          // allocation decision.
          if (
            !hasHistoricalQuantity &&
            existingLine.line_type === "ITEM" &&
            line.line_type === "ITEM" &&
            (itemChanged || warehouseChanged) &&
            !allocationsProvided
          ) {
            throw new Error(
              `PO line ${existingLine.line_no}: allocations must be submitted when the item or warehouse changes`,
            );
          }

          // Prevent conversion to a non-item line while draft or historical
          // allocation records are still attached.
          if (
            !hasHistoricalQuantity &&
            existingLine.line_type === "ITEM" &&
            line.line_type !== "ITEM"
          ) {
            const allocationCheck = await client.query<{ exists: boolean }>(
              `
    SELECT EXISTS (
      SELECT 1
      FROM inventory_allocations
      WHERE purchase_order_line_id = $1
        AND company_id = $2
    ) AS exists
    `,
              [existingLine.id, companyId],
            );

            if (allocationCheck.rows[0]?.exists) {
              throw new Error(
                `Cannot change PO line ${existingLine.line_no} from ITEM to ${line.line_type}: allocation records exist. Resolve the allocations first.`,
              );
            }
          }
          const lineUnchanged =
            !lineTypeChanged &&
            !itemChanged &&
            !warehouseChanged &&
            sameNullableText(existingLine.gl_account_id, line.gl_account_id) &&
            (existingLine.description ?? "") === (line.description ?? "") &&
            sameNullableText(existingLine.uom_id, line.uom_id) &&
            nearly(existingLine.quantity, line.quantity) &&
            nearly(existingLine.unit_cost, line.unit_cost) &&
            sameNullableText(existingLine.discount_type, line.discount_type) &&
            nearly(existingLine.discount_value, line.discount_value) &&
            nearly(existingLine.discount_amount, line.discount_amount) &&
            nearly(existingLine.vat_percent, line.vat_percent) &&
            nearly(existingLine.vat_amount, line.vat_amount) &&
            nearly(existingLine.net_amount, line.net_amount) &&
            nearly(existingLine.gross_amount, line.gross_amount) &&
            Number(existingLine.line_no) === Number(assignedLineNo) &&
            sameNullableText(existingLine.energy_site_id, line.energy_site_id);

          if (lineUnchanged) {
            unchangedLineIds.add(existingLine.id);
          }

          const updateLineResult = lineUnchanged
            ? { rowCount: 1 }
            : await client.query(
            `
            UPDATE purchase_order_lines
            SET
              line_type = $1,
              item_id = $2,
              gl_account_id = $3,
              description = $4,
              warehouse_id = $5,
              uom_id = $6,
              quantity = $7,
              unit_cost = $8,
              discount_type = $9,
              discount_value = $10,
              discount_amount = $11,
              vat_percent = $12,
              vat_amount = $13,
              net_amount = $14,
              gross_amount = $15,
              line_no = $16,
              energy_site_id = $20,
              updated_at = NOW()
            WHERE id = $17
              AND purchase_order_id = $18
              AND company_id = $19
              AND is_deleted = false
          `,
            [
              line.line_type,
              line.item_id || null,
              line.gl_account_id || null,
              line.description || null,
              line.warehouse_id || null,
              line.uom_id || null,
              line.quantity,
              line.unit_cost,
              line.discount_type || null,
              line.discount_value || 0,
              line.discount_amount || 0,
              line.vat_percent || 0,
              line.vat_amount || 0,
              line.net_amount || 0,
              line.gross_amount || 0,
              // lineNo,
              assignedLineNo,
              line.id,
              id,
              companyId,
              line.energy_site_id || null,
            ],
          );

          if (!updateLineResult.rowCount) {
            throw new Error(`Failed to update PO line ${line.id}`);
          }

          purchaseOrderLineId = line.id;
          isExistingLine = true;
        }
      } else {
        const entriesWithUndefined = Object.entries(line).map(
          ([key, value]) => [key, value === null ? undefined : value],
        );

        const sanitizedLine = Object.fromEntries(
          entriesWithUndefined,
        ) as PurchaseOrderLine;

        purchaseOrderLineId = await this.insertLine(
          client,
          companyId,
          id,
          sanitizedLine,
          // lineNo,
          assignedLineNo,
        );
      }

      // 9. Save allocations only for editable ITEM lines.
      // Received/cancelled/invoiced lines are deliberately preserved.
      const hasHistoricalQuantity = isExistingLine
        ? (() => {
            const existing = existingLineMap.get(purchaseOrderLineId);
            if (!existing) return false;

            return (
              Number(existing.received_quantity || 0) > 0 ||
              Number(existing.cancelled_quantity || 0) > 0 ||
              Number(existing.invoiced_quantity || 0) > 0
            );
          })()
        : false;

      const allocationsProvided =
        line.allocations !== undefined || line.initialAllocations !== undefined;

      if (
        line.line_type === "ITEM" &&
        !hasHistoricalQuantity &&
        allocationsProvided
      ) {
        const allocations = line.allocations ?? line.initialAllocations ?? [];

        if (!line.item_id) {
          throw new Error(`Line ${assignedLineNo}: item is required`);
        }

        // Same line, same allocations: nothing to rewrite
        if (
          isExistingLine &&
          unchangedLineIds.has(purchaseOrderLineId) &&
          existingAllocationSignatures.get(purchaseOrderLineId) ===
            allocationSignature(allocations as Parameters<typeof allocationSignature>[0])
        ) {
          continue;
        }

        await this.saveLineAllocations(
          client,
          companyId,
          id,
          purchaseOrderLineId,
          line.item_id,
          line.warehouse_id || null,
          allocations,
        );
      }

      // lineNo += 10000;
    }

    // 10. Replace addresses within the caller's transaction.
    await client.query(
      `
      DELETE FROM purchase_order_addresses
      WHERE purchase_order_id = $1
        AND company_id = $2
    `,
      [id, companyId],
    );

    if (payload.primary_address) {
      await this.insertAddress(client, id, payload.primary_address, companyId);
    }

    if (payload.billing_address) {
      await this.insertAddress(client, id, payload.billing_address, companyId);
    }

    if (payload.shipping_address) {
      await this.insertAddress(client, id, payload.shipping_address, companyId);
    }

    // 11. Recalculate from actual active PO lines, not submitted header totals.
    await this.recalculateTotals(client, id);
    await this.recalculateStatus(client, id);

    // 12. Return final active lines.
    const finalLines = await client.query<{
      id: string;
      item_id: string;
      warehouse_id: string;
      line_no: number;
    }>(
      `
      SELECT
        id,
        item_id,
        warehouse_id,
        line_no
      FROM purchase_order_lines
      WHERE purchase_order_id = $1
        AND company_id = $2
        AND is_deleted = false
      ORDER BY line_no
    `,
      [id, companyId],
    );

    return finalLines.rows;
  }

  static async delete(companyId: string, id: string): Promise<void> {
    const existing = await pool.query(
      `SELECT status FROM purchase_orders WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    if (!existing.rows.length) throw new Error("Purchase order not found");
    if (
      existing.rows[0].status === "received" ||
      existing.rows[0].status === "partial_received"
    ) {
      throw new Error(
        "Cannot delete document shell while historical ledger entries remain linked.",
      );
    }

    const result = await pool.query(
      `DELETE FROM purchase_orders WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );

    if (!result.rowCount) throw new Error("Purchase order not found");
  }

  static async post(companyId: string, id: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT status, is_posted FROM purchase_orders WHERE id = $1 AND company_id = $2`,
        [id, companyId],
      );

      if (!result.rows.length) throw new Error("Purchase order not found");
      if (result.rows[0].is_posted)
        throw new Error("Purchase order already posted");

      await client.query(
        `UPDATE purchase_orders SET is_posted = true, posted_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [id],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  static async insertLine(
    client: PoolClient,
    companyId: string,
    purchaseOrderId: string,
    line: PurchaseOrderLine,
    lineNo: number,
  ): Promise<string> {
    const result = await client.query<{ id: string }>(
      `
      INSERT INTO purchase_order_lines (
        company_id,
        purchase_order_id,
        line_no,
        line_type,
        item_id,
        gl_account_id,
        description,
        warehouse_id,
        uom_id,
        quantity,
        received_quantity,
        unit_cost,
        discount_type,
        discount_value,
        discount_amount,
        vat_percent,
        vat_amount,
        net_amount,
        gross_amount,
        energy_site_id,
        is_deleted,
        created_at
      )
      VALUES (
        $1,$2,$3,$4,
        $5,$6,$7,$8,
        $9,$10,$11,$12,
        $13,$14,$15,$16,
        $17,$18,$19,$20,
        false,
        NOW()
      )
      RETURNING id
    `,
      [
        companyId,
        purchaseOrderId,
        lineNo,
        line.line_type,
        line.item_id || null,
        line.gl_account_id || null,
        line.description || null,
        line.warehouse_id || null,
        line.uom_id || null,
        line.quantity || 0,
        line.received_quantity || 0,
        line.unit_cost || 0,
        line.discount_type || null,
        line.discount_value || 0,
        line.discount_amount || 0,
        line.vat_percent || 0,
        line.vat_amount || 0,
        line.net_amount || 0,
        line.gross_amount || 0,
        line.energy_site_id || null,
      ],
    );

    const insertedId = result.rows[0]?.id;

    if (!insertedId) {
      throw new Error("Failed to create purchase order line");
    }

    return insertedId;
  }

  private static async insertAddress(
    client: PoolClient,
    purchaseOrderId: string,
    address: PurchaseOrderAddress,
    companyId: string,
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO purchase_order_addresses
      (
          purchase_order_id,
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
      VALUES
      (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          $11,$12,$13,$14,$15,$16
      )
      `,
      [
        purchaseOrderId,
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

  static async recalculateStatus(
    client: PoolClient,
    purchaseOrderId: string,
  ): Promise<void> {
    const result = await client.query<{
      line_count: string;
      all_received: boolean;
      any_received: boolean;
    }>(
      `
        SELECT
          COUNT(*)::text AS line_count,

          COALESCE(
            BOOL_AND(
              COALESCE(received_quantity, 0)
              + COALESCE(cancelled_quantity, 0)
              >= quantity
            ),
            false
          ) AS all_received,

          COALESCE(
            BOOL_OR(
              COALESCE(received_quantity, 0)
              + COALESCE(cancelled_quantity, 0) > 0
            ),
            false
          ) AS any_received

        FROM purchase_order_lines
        WHERE purchase_order_id = $1
          AND is_deleted = false
          AND line_type = 'ITEM'
      `,
      [purchaseOrderId],
    );

    const summary = result.rows[0];

    let status: string;

    if (Number(summary.line_count) === 0) {
      status = "open";
    } else if (summary.all_received) {
      status = "received";
    } else if (summary.any_received) {
      status = "partial_received";
    } else {
      status = "open";
    }

    await client.query(
      `
        UPDATE purchase_orders
        SET
          status = $1,
          updated_at = NOW()
        WHERE id = $2
      `,
      [status, purchaseOrderId],
    );
  }

  static async updateReceivedQuantity(
    client: PoolClient,
    purchaseOrderLineId: string,
    receivedQty: number,
  ): Promise<void> {
    await client.query(
      `
    UPDATE purchase_order_lines
    SET
      received_quantity =
        COALESCE(received_quantity, 0) + $1,

      remaining_quantity =
        quantity - (
          COALESCE(received_quantity,0)
          + $1
          + COALESCE(cancelled_quantity,0)
        ),

      updated_at = NOW()

    WHERE id = $2
    `,
      [receivedQty, purchaseOrderLineId],
    );
  }

  // Add this inside your PurchaseOrderService class

  static async saveLineAllocations(
    client: PoolClient,
    companyId: string,
    purchaseOrderId: string,
    purchaseOrderLineId: string,
    itemId: string,
    warehouseId: string | null,
    initialAllocations: PO_StockAllocationRecord[],
  ): Promise<void> {
    // 1. Lock and validate the PO line.
    const lineResult = await client.query<{
      id: string;
      item_id: string | null;
      warehouse_id: string | null;
      line_type: string;
      quantity: string | number;
      received_quantity: string | number | null;
      cancelled_quantity: string | number | null;
      invoiced_quantity: string | number | null;
      is_deleted: boolean;
    }>(
      `
      SELECT
        id,
        item_id,
        warehouse_id,
        line_type,
        quantity,
        COALESCE(received_quantity, 0) AS received_quantity,
        COALESCE(cancelled_quantity, 0) AS cancelled_quantity,
        COALESCE(invoiced_quantity, 0) AS invoiced_quantity,
        is_deleted
      FROM purchase_order_lines
      WHERE id = $1
        AND purchase_order_id = $2
        AND company_id = $3
      FOR UPDATE
    `,
      [purchaseOrderLineId, purchaseOrderId, companyId],
    );

    const line = lineResult.rows[0];

    if (!line) {
      throw new Error("Purchase order line not found");
    }

    if (line.is_deleted) {
      throw new Error("Cannot save allocations for a deleted PO line");
    }

    if (line.line_type !== "ITEM") {
      throw new Error("Allocations can only be saved for ITEM lines");
    }

    if (!line.item_id || line.item_id !== itemId) {
      throw new Error("Allocation item does not match the PO line item");
    }

    if (!sameNullableText(line.warehouse_id, warehouseId)) {
      throw new Error(
        "Allocation warehouse does not match the PO line warehouse",
      );
    }

    const receivedQty = Number(line.received_quantity || 0);
    const cancelledQty = Number(line.cancelled_quantity || 0);
    const invoicedQty = Number(line.invoiced_quantity || 0);

    // 2. Never replace allocations after receiving or invoicing.
    if (receivedQty > 0 || invoicedQty > 0) {
      return;
    }

    // 3. Protect receipt and GRNI history even if received_quantity is inconsistent.
    const historyResult = await client.query<{
      has_receipts: boolean;
      has_grni: boolean;
    }>(
      `
      SELECT
        EXISTS (
          SELECT 1
          FROM purchase_receipt_lines
          WHERE purchase_order_line_id = $1
            AND company_id = $2
        ) AS has_receipts,

        EXISTS (
          SELECT 1
          FROM grni_entries
          WHERE purchase_order_line_id = $1
            AND company_id = $2
        ) AS has_grni
    `,
      [purchaseOrderLineId, companyId],
    );

    if (
      historyResult.rows[0]?.has_receipts ||
      historyResult.rows[0]?.has_grni
    ) {
      throw new Error(
        "Cannot replace PO allocations because receipt or GRNI history exists",
      );
    }

    // 4. Lock existing allocations.
    const existingAllocationsResult = await client.query<ExistingAllocation>(
      `
        SELECT
          id,
          status,
          allocated_quantity,
          unit_cost,
          total_cost,
          inbound_entry_id,
          outbound_entry_id,
          purchase_invoice_line_id,
          sales_order_line_id,
          debit_note_line_id,
          credit_note_line_id,
          journal_line_id,
          source_allocation_id
        FROM inventory_allocations
        WHERE purchase_order_line_id = $1
          AND company_id = $2
        FOR UPDATE
      `,
      [purchaseOrderLineId, companyId],
    );

    // 5. Only replace unused, zero-value draft reservations.
    for (const allocation of existingAllocationsResult.rows) {
      const hasReferences =
        allocation.inbound_entry_id !== null ||
        allocation.outbound_entry_id !== null ||
        allocation.purchase_invoice_line_id !== null ||
        allocation.sales_order_line_id !== null ||
        allocation.debit_note_line_id !== null ||
        allocation.credit_note_line_id !== null ||
        allocation.journal_line_id !== null ||
        allocation.source_allocation_id !== null;

      if (
        allocation.status !== "ACTIVE" ||
        hasReferences ||
        Number(allocation.unit_cost || 0) !== 0 ||
        Number(allocation.total_cost || 0) !== 0
      ) {
        throw new Error(
          "Existing allocation has historical references or a value and cannot be replaced",
        );
      }
    }

    // 6. Validate incoming allocations before deleting anything.
    const allocations = (initialAllocations || []) as POAllocationInput[];

    const outstandingQuantity = Math.max(
      0,
      Number(line.quantity) - receivedQty - cancelledQty,
    );

    let totalAllocationQuantity = 0;

    for (const allocation of allocations) {
      const quantity = Number(allocation.quantity);

      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error("Allocation quantity must be greater than zero");
      }

      totalAllocationQuantity += quantity;
    }

    if (totalAllocationQuantity > outstandingQuantity + 0.000001) {
      throw new Error(
        `Total allocation quantity (${totalAllocationQuantity}) exceeds outstanding PO quantity (${outstandingQuantity})`,
      );
    }

    if (allocations.length > 0 && !warehouseId) {
      throw new Error("A warehouse is required for stock allocations");
    }

    // Batch / serial rules of the item (items.tracking_type)
    await assertInboundTracking(
      client,
      companyId,
      allocations.map((allocation, index) => ({
        itemId,
        quantity: Number(allocation.quantity),
        batchNo: allocation.batch_no,
        serialNo: getTrackingCode(allocation),
        label: `Allocation ${index + 1}`,
      })),
      { checkInStock: true },
    );

    // 7. Delete only the previously verified draft reservations.
    if (existingAllocationsResult.rows.length > 0) {
      const deleteResult = await client.query(
        `
        DELETE FROM inventory_allocations
        WHERE purchase_order_line_id = $1
          AND company_id = $2
          AND status = 'ACTIVE'
          AND inbound_entry_id IS NULL
          AND outbound_entry_id IS NULL
          AND purchase_invoice_line_id IS NULL
          AND sales_order_line_id IS NULL
          AND debit_note_line_id IS NULL
          AND credit_note_line_id IS NULL
          AND journal_line_id IS NULL
          AND source_allocation_id IS NULL
          AND COALESCE(unit_cost, 0) = 0
          AND COALESCE(total_cost, 0) = 0
      `,
        [purchaseOrderLineId, companyId],
      );

      if (deleteResult.rowCount !== existingAllocationsResult.rows.length) {
        throw new Error(
          "Allocation replacement failed: not all existing draft allocations could be removed",
        );
      }
    }

    // No new reservations requested.
    if (allocations.length === 0) {
      return;
    }

    // 8. Insert normalized allocation reservations.
    for (const allocation of allocations) {
      const trackingCode = getTrackingCode(allocation);

      await client.query(
        `
        INSERT INTO inventory_allocations (
          company_id,
          inbound_entry_id,
          outbound_entry_id,
          purchase_order_line_id,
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
        VALUES (
          $1,
          NULL,
          NULL,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          $7,
          $8,
          $9,
          $10,
          $11,
          0,
          0,
          'FIFO',
          'ACTIVE'
        )
      `,
        [
          companyId,
          purchaseOrderLineId,
          itemId,
          warehouseId,
          allocation.location_id || null,
          allocation.batch_no || null,
          trackingCode,
          allocation.expiry_date || null,
          allocation.date_received || null,
          allocation.prod_date || null,
          Number(allocation.quantity),
        ],
      );
    }
  }

  private static validatePayload(payload: PurchaseOrderPayload): void {
    const order = payload.order;

    if (!order.supplier_id) {
      throw new Error("Supplier is required");
    }

    if (!order.order_date) {
      throw new Error("Order date is required");
    }

    if (!payload.lines.length) {
      throw new Error("At least one line is required");
    }

    payload.lines.forEach((line, index) => {
      const row = index + 1;

      if (!line.line_type) {
        throw new Error(`Line ${row}: line type is required`);
      }

      switch (line.line_type) {
        case "ITEM":
          if (!line.item_id) {
            throw new Error(`Line ${row}: item is required`);
          }

          if (!line.uom_id) {
            throw new Error(`Line ${row}: UOM is required`);
          }

          if (Number(line.quantity) <= 0) {
            throw new Error(`Line ${row}: quantity must be greater than zero`);
          }

          if (Number(line.unit_cost) < 0) {
            throw new Error(`Line ${row}: invalid unit cost`);
          }

          break;

        case "GL_ACCOUNT":
          if (!line.gl_account_id) {
            throw new Error(`Line ${row}: GL account is required`);
          }

          if (Number(line.quantity) <= 0) {
            throw new Error(`Line ${row}: quantity must be greater than zero`);
          }

          if (Number(line.unit_cost) < 0) {
            throw new Error(`Line ${row}: invalid amount`);
          }

          break;

        case "COMMENT":
          break;

        default:
          throw new Error(`Line ${row}: invalid line type`);
      }
    });

    if (!payload.billing_address) {
      throw new Error("Billing address is required");
    }

    if (!payload.shipping_address) {
      throw new Error("Shipping address is required");
    }
  }

  public static async recalculateTotals(
    client: PoolClient,
    purchaseOrderId: string,
  ): Promise<void> {
    await client.query(
      `
    UPDATE purchase_orders
    SET
      subtotal = totals.subtotal,
      tax_amount = totals.tax_amount,
      total_amount = totals.total_amount,
      updated_at = NOW()
    FROM (
      SELECT
        COALESCE(SUM(net_amount), 0) AS subtotal,
        COALESCE(SUM(vat_amount), 0) AS tax_amount,
        COALESCE(SUM(gross_amount), 0) AS total_amount
      FROM purchase_order_lines
      WHERE purchase_order_id = $1
        AND is_deleted = false
    ) totals
    WHERE purchase_orders.id = $1
    `,
      [purchaseOrderId],
    );
  }
}