// lib/services/debit-notes/debit-note.service.ts

import { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { FetchParams, FetchResponse } from "@/types/table";
import {
  DebitNote,
  DebitNoteAddress,
  DebitNoteLine,
  DebitNoteLineUI,
  DebitNotePayload,
  StockDispatchLine,
} from "@/types/debit-note";
import { DebitNotePayloadSchema } from "@/lib/validations/debit-note.schema";
import { StockDeAllocationRecord } from "@/app/components/shared/modals/StockDeAllocationModal";
import { StockDeAllocationValidationService } from "./stock-deallocation-validation.service";
import { StockReservationService } from "@/lib/services/inventory/stock-reservation.service";

/* ------------------------------------------------------------ energy site link */

let dnLineSiteColumnReady = false;

/**
 * debit_note_lines.energy_site_id links a line to an energy site (Energy > Sites).
 * Also added by scripts/sql/2026-12-16_debit_note_line_energy_site.sql; checked here
 * (without locking the table) so the screen works before that script has been run.
 */
async function ensureDnLineSiteColumn(db: Pick<PoolClient, "query"> = pool): Promise<void> {
  if (dnLineSiteColumnReady) return;
  const { rows } = await db.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'debit_note_lines' AND column_name = 'energy_site_id'`,
  );
  if (!rows.length) {
    await db.query(`ALTER TABLE debit_note_lines ADD COLUMN IF NOT EXISTS energy_site_id uuid`);
  }
  dnLineSiteColumnReady = true;
}

const normText = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
};
const sameText = (a: unknown, b: unknown) => normText(a) === normText(b);
/** Equal to 6 decimals (numeric columns vs. values worked out in the browser). */
const nearly = (a: unknown, b: unknown) => Math.abs(Number(a ?? 0) - Number(b ?? 0)) < 0.000001;

/** Return allocations as one comparable text: source allocation + quantity, order-independent. */
const allocationSignature = (rows: { source: string; qty: number }[]) =>
  rows
    .filter((r) => r.qty > 0)
    .map((r) => `${r.source}|${r.qty.toFixed(6)}`)
    .sort()
    .join("~");

const ADDRESS_FIELDS = [
  "address_type",
  "name",
  "phone",
  "email",
  "address_1",
  "address_2",
  "city",
  "state",
  "postcode",
  "country",
  "contact_person",
  "contact_name",
] as const;
const addressSignature = (a: Record<string, unknown>) =>
  ADDRESS_FIELDS.map((f) => normText(a[f]) ?? "").join("|");

export class DebitNoteService {
  static async list(companyId: string): Promise<DebitNote[]> {
    const result = await pool.query(
      `
      SELECT dn.*, p.name AS supplier_name
      FROM debit_notes dn
      LEFT JOIN parties p ON p.id = dn.supplier_id
      WHERE dn.company_id = $1
      ORDER BY dn.created_at DESC
      `,
      [companyId],
    );
    return result.rows;
  }

  static async listPaginated(
    companyId: string,
    params: FetchParams,
  ): Promise<FetchResponse<DebitNote>> {
    const {
      page = 1,
      pageSize = 20,
      filters = {},
      sortBy,
      sortOrder = "DESC",
    } = params;
    const offset = (page - 1) * pageSize;

    const SORT_FIELDS: Record<string, string> = {
      debitNoteCode: "dn.debit_note_no",
      document_date: "dn.document_date",
      supplierCreditNoteDate: "dn.invoice_date",
      supp_order_no: "dn.supp_order_no",
      previous_code: "dn.previous_code",
      current_stage: "cos.name",
      supplierNo: "dn.supplier_no",
      supplierName: "dn.supplier_name",
      supplierCity: "dna.city",
      purchaser: "dn.purchaser",
      currency_code: "c.code",
      Amount: "dn.subtotal",
      tax_amount: "dn.tax_amount",
      "Amount (incl VAT)": "dn.total_amount",
      receipt_date: "dn.receipt_date",
      deliveryDate: "dn.delivery_date",
      shipment_method: "sm.name",
    };

    const orderByColumn =
      sortBy && SORT_FIELDS[sortBy] ? SORT_FIELDS[sortBy] : "dn.debit_note_no";
    const orderDirection = sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    const queryValues: (string | number)[] = [companyId];

    // Explicitly exclude completed/posted records
    const whereClauses = [
      "dn.company_id = $1",
      // "dn.status::text != 'completed'",
      "dn.is_posted = false",
      // "dn.status::text NOT IN ('completed', 'posted')",
    ];

    // Dynamic Filters
    Object.entries(filters).forEach(([colKey, filter]) => {
      if (!filter) return;

      if (filter.value !== undefined && filter.value !== "") {
        if (colKey === "currency_code" || colKey === "currency") {
          queryValues.push(String(filter.value));
          whereClauses.push(`c.code = $${queryValues.length}`);
        } else if (colKey === "current_stage") {
          queryValues.push(String(filter.value));
          whereClauses.push(`cos.name = $${queryValues.length}`);
        } else if (colKey === "status") {
          queryValues.push(String(filter.value));
          whereClauses.push(`dn.status::text = $${queryValues.length}`);
        } else if (colKey === "debitNoteCode" || colKey === "debit_note_no") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`dn.debit_note_no ILIKE $${queryValues.length}`);
        } else if (colKey === "supplierCreditNoteNo") {
          // "Suppl. CN No." shows supp_order_no (there is no supplier_cn_no column)
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`dn.supp_order_no ILIKE $${queryValues.length}`);
        } else if (colKey === "supplierName") {
          queryValues.push(`%${filter.value}%`);
          whereClauses.push(`dn.supplier_name ILIKE $${queryValues.length}`);
        }
      }

      if (filter.from !== undefined && filter.from !== "") {
        queryValues.push(filter.from);
        const idx = queryValues.length;
        if (colKey === "supplierCreditNoteDate" || colKey === "invoice_date")
          whereClauses.push(`dn.invoice_date >= $${idx}::date`);
        // "Amount" shows subtotal (debit_notes has no net_amount column)
        if (colKey === "Amount" || colKey === "net_amount")
          whereClauses.push(`dn.subtotal >= $${idx}::numeric`);
      }

      if (filter.to !== undefined && filter.to !== "") {
        queryValues.push(filter.to);
        const idx = queryValues.length;
        if (colKey === "supplierCreditNoteDate" || colKey === "invoice_date")
          whereClauses.push(`dn.invoice_date <= $${idx}::date`);
        if (colKey === "Amount" || colKey === "net_amount")
          whereClauses.push(`dn.subtotal <= $${idx}::numeric`);
      }
    });

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    // Joins. The stage comes from dn.stage_id (set by the stage buttons); addresses are
    // looked up per row (one row each), so no DISTINCT is needed.
    const joinSql = `
      FROM debit_notes dn
      LEFT JOIN currencies c ON c.id = dn.currency_id
      LEFT JOIN shipment_method sm ON sm.id = dn.shipment_method_id
      LEFT JOIN common_order_stages cos ON cos.id = dn.stage_id
      LEFT JOIN LATERAL (
        SELECT a.address_1, a.address_2, a.city, a.county, a.postcode, a.country, a.phone, a.email
          FROM debit_note_addresses a
         WHERE a.debit_note_id = dn.id AND a.address_type = 'primary'
         LIMIT 1
      ) dna ON true
      LEFT JOIN LATERAL (
        SELECT a.address_1, a.address_2, a.city, a.county, a.postcode
          FROM debit_note_addresses a
         WHERE a.debit_note_id = dn.id AND a.address_type = 'shipping'
         LIMIT 1
      ) ship_a ON true
    `;

    // One query: the page of rows and the total (window count) together
    const dataQueryValues = [...queryValues, pageSize, offset];
    const limitIdx = dataQueryValues.length - 1;
    const offsetIdx = dataQueryValues.length;

    const dataQuery = `
      SELECT
        dn.*,
        dn.debit_note_no AS "debitNoteCode",
        dn.supp_order_no AS "supplierCreditNoteNo",
        dn.invoice_date AS "supplierCreditNoteDate",
        dn.supplier_no AS "supplierNo",
        dn.subtotal AS "Amount",
        dn.total_amount AS "Amount (incl VAT)",
        c.code AS currency_code,
        cos.name AS current_stage,
        sm.name AS shipment_method,

        -- Primary / Supplier Address
        dna.address_1 AS "supplierAddress",
        dna.address_2 AS "supplierAddress2",
        dna.city AS "supplierCity",
        dna.county AS "supplierCounty",
        dna.postcode AS "supplierPostCode",
        dna.country AS country,
        dna.phone AS "supplierContactTelephone",
        dna.email AS "supplierContactEmail",

        -- Shipping Address
        ship_a.address_1 AS "shipToSupplierLocAddress",
        ship_a.address_2 AS "shipToSupplierLocAaddress2",
        ship_a.city AS "shipToSupplierLocCity",
        ship_a.county AS "shipToSupplierLocCounty",
        ship_a.postcode AS "shipToSupplierLocPostCode",

        COUNT(*) OVER() AS total_records
      ${joinSql}
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderDirection} NULLS LAST, dn.id ${orderDirection}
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
   * Lines of a debit note with their return allocations, as the form uses them.
   * One function for the note screen, the lines route and the save response.
   */
  static async loadLines(
    db: Pick<PoolClient, "query">,
    companyId: string,
    id: string,
  ) {
    await ensureDnLineSiteColumn(db);

    // 1. Fetch Debit Note Lines
    //  dnl.quantity AS remaining_quantity,

    const linesPromise = db.query(
      `
      SELECT 
        dnl.*,
        GREATEST(
          dnl.quantity
          - COALESCE(dnl.returned_quantity, 0)
          - COALESCE(dnl.cancelled_quantity, 0),
          0
        ) AS remaining_quantity,        
        
        i.item_code,
        i.name AS item_name,      

        gl.code AS account_code,
        gl.name AS account_name,

        w.code AS warehouse_code,
        w.name AS warehouse_name,

        dnl.warehouse_location_id AS location_id,
        wl.code AS location_code,
        wl.title AS location_name,

        u.name AS uom_name,

        es.site_no AS energy_site_no,
        (to_jsonb(es)->>'client_site_no') AS energy_client_site_no

      FROM debit_note_lines dnl

      LEFT JOIN items i ON dnl.item_id = i.id AND i.company_id = $2

      LEFT JOIN chart_of_accounts gl ON dnl.gl_account_id = gl.id AND gl.company_id = $2

      LEFT JOIN warehouses w ON dnl.warehouse_id = w.id AND w.company_id = $2

      LEFT JOIN warehouse_locations wl ON dnl.warehouse_id = wl.warehouse_id AND dnl.warehouse_location_id = wl.id AND w.company_id = $2

      LEFT JOIN uoms u ON dnl.uom_id = u.id AND u.company_id = $2

      LEFT JOIN energy_sites es ON es.id = dnl.energy_site_id AND es.company_id = $2

      WHERE dnl.debit_note_id = $1 AND dnl.company_id = $2 AND dnl.is_deleted = false
      ORDER BY dnl.line_no
      `,
      [id, companyId],
    );

    // 2. Stock held / returned for the note's lines (one row per stock layer). Draft notes:
    //    the open holds. Shipped / posted notes: what each line returned.
    const allocationsPromise = db.query(
      `
      SELECT
        r.id::text AS id,
        r.layer_id::text AS layer_id,
        r.document_line_id::text AS debit_note_line_id,
        r.item_id::text AS item_id,
        r.warehouse_id::text AS warehouse_id,
        r.location_id::text AS location_id,
        wl.title AS location_name,
        CASE WHEN d.is_posted OR d.is_dispatched THEN r.quantity ELSE r.quantity - r.consumed_quantity END AS return_quantity,
        ile.quantity AS original_quantity,
        ile.remaining_quantity AS on_hand,
        r.batch_no,
        r.serial_no,
        TO_CHAR(r.expiry_date, 'YYYY-MM-DD') AS expiry_date,
        TO_CHAR(r.date_received, 'YYYY-MM-DD') AS date_received,
        TO_CHAR(r.prod_date, 'YYYY-MM-DD') AS prod_date,
        r.unit_cost,
        (
          COALESCE((SELECT SUM(o.quantity - o.consumed_quantity)
                      FROM stock_reservations o
                     WHERE o.company_id = r.company_id AND o.layer_id = r.layer_id
                       AND o.status = 'ACTIVE' AND o.document_id <> r.document_id), 0)
        ) AS held_by_others
      FROM stock_reservations r
      JOIN debit_notes d ON d.id = r.document_id AND d.company_id = r.company_id
      LEFT JOIN inventory_ledger_entries ile ON ile.id = r.layer_id
      LEFT JOIN warehouse_locations wl ON wl.id = r.location_id
      WHERE r.company_id = $2
        AND r.document_type = 'DEBIT_NOTE'
        AND r.document_id = $1
        AND (
          (r.status = 'ACTIVE' AND r.quantity > r.consumed_quantity)
          OR ((d.is_posted OR d.is_dispatched) AND r.status IN ('ACTIVE', 'CONSUMED'))
        )
      ORDER BY r.created_at, r.id
      `,
      [id, companyId],
    );

    // Notes shipped before stock holds existed: what they returned is in the old rows
    const legacyPromise = db.query(
      `
      SELECT
        ia.id::text AS id,
        COALESCE(ia.source_allocation_id, ia.id)::text AS layer_id,
        ia.debit_note_line_id::text AS debit_note_line_id,
        ia.warehouse_location_id::text AS location_id,
        wl.title AS location_name,
        ia.allocated_quantity AS return_quantity,
        source.allocated_quantity AS original_quantity,
        ia.batch_no,
        COALESCE(NULLIF(BTRIM(ia.serial_no), ''), NULLIF(BTRIM(ia.bin_code), '')) AS serial_no,
        TO_CHAR(ia.expiry_date, 'YYYY-MM-DD') AS expiry_date,
        TO_CHAR(COALESCE(ia.date_received, ia.created_at::date), 'YYYY-MM-DD') AS date_received,
        TO_CHAR(ia.prod_date, 'YYYY-MM-DD') AS prod_date,
        ia.unit_cost
      FROM inventory_allocations ia
      JOIN debit_note_lines dnl ON dnl.id = ia.debit_note_line_id AND dnl.company_id = ia.company_id
      JOIN debit_notes d ON d.id = dnl.debit_note_id AND d.company_id = dnl.company_id
      LEFT JOIN inventory_allocations source ON source.id = ia.source_allocation_id AND source.company_id = ia.company_id
      LEFT JOIN warehouse_locations wl ON wl.id = ia.warehouse_location_id
      WHERE d.id = $1
        AND ia.company_id = $2
        AND ia.source_allocation_id IS NOT NULL
        AND (d.is_posted OR d.is_dispatched)
      ORDER BY ia.created_at, ia.id
      `,
      [id, companyId],
    );

    const [linesResult, allocationsResult, legacyResult] = await Promise.all([
      linesPromise,
      allocationsPromise,
      legacyPromise,
    ]);
    const lineIdsWithHolds = new Set(allocationsResult.rows.map((r) => String(r.debit_note_line_id)));
    for (const row of legacyResult.rows) {
      if (lineIdsWithHolds.has(String(row.debit_note_line_id))) continue;
      allocationsResult.rows.push({ ...row, on_hand: 0, held_by_others: 0 });
    }

    // 3. Map Allocations to individual lines accurately
    const linesWithAllocations = linesResult.rows.map((line) => {
      const lineAllocations = allocationsResult.rows
        .filter((alloc) => alloc.debit_note_line_id === line.id)
        .map((alloc) => {
          const returnQuantity = Number(alloc.return_quantity) || 0;
          const original = Number(alloc.original_quantity) || 0;
          // Free for this line = on hand − what other documents hold (this line's own
          // hold is part of it)
          const freeForLine = Math.max(0, (Number(alloc.on_hand) || 0) - (Number(alloc.held_by_others) || 0));
          return {
            id: alloc.layer_id,

            // The stock layer returned from: the modal and the save use it as the source
            source_allocation_id: alloc.layer_id,
            purchase_order_line_id: null,
            purchase_invoice_line_id: null,
            debit_note_line_id: alloc.debit_note_line_id,
            inbound_entry_id: alloc.layer_id,

            date_received: alloc.date_received || "",
            prod_date: alloc.prod_date || "",
            expiry_date: alloc.expiry_date || "",

            batch_no: alloc.batch_no || "",
            bin_code: alloc.serial_no || "",
            serial_no: alloc.serial_no || "",

            location_id: alloc.location_id || "",
            location_name: alloc.location_name || "",

            allocated_quantity: original,
            returned_quantity: Math.max(0, Number((original - freeForLine).toFixed(6))),
            available_quantity: Math.max(0, Number((freeForLine - returnQuantity).toFixed(6))),
            return_quantity: returnQuantity,

            unit_cost: Number(alloc.unit_cost) || 0,
          };
        });

      // const totalAllocated = lineAllocations.reduce(
      //   (sum, a) => sum + a.allocated_quantity,
      //   0,
      // );

      const totalReturnQuantity = lineAllocations.reduce(
        (sum, a) => sum + Number(a.return_quantity || 0),
        0,
      );

      return {
        ...line,
        quantity: Number(line.quantity) || 0,
        unit_cost: Number(line.unit_cost) || 0,
        allocations: lineAllocations,
        initialAllocations: lineAllocations,

        is_allocated:
          line.line_type === "ITEM" &&
          Number(line.quantity || 0) > 0 &&
          Math.abs(totalReturnQuantity - Number(line.quantity || 0)) < 0.000001,

        // is_allocated:
        //   lineAllocations.length > 0 &&
        //   totalAllocated === Number(line.quantity),
      };
    });

    return linesWithAllocations;
  }

  static async get(companyId: string, id: string) {
    // Header, lines (with allocations) and addresses are independent: load them in parallel
    const orderPromise = pool.query(
      `
      SELECT dn.*,
        pt.name AS payment_terms,
        pm.name AS payment_method,
        sm.name AS shipment_method
      FROM debit_notes dn
      LEFT JOIN payment_terms pt ON pt.id = dn.payment_terms_id
      LEFT JOIN payment_method pm ON pm.id = dn.payment_method_id
      LEFT JOIN shipment_method sm ON sm.id = dn.shipment_method_id
      WHERE dn.id = $1 AND dn.company_id = $2
      `,
      [id, companyId],
    );
    const addressPromise = pool.query(
      `SELECT * FROM debit_note_addresses WHERE debit_note_id = $1 AND company_id = $2`,
      [id, companyId],
    );
    const linesPromise = this.loadLines(pool, companyId, id);

    const [orderResult, addressResult, linesWithAllocations] = await Promise.all([
      orderPromise,
      addressPromise,
      linesPromise,
    ]);

    if (!orderResult.rows.length) return null;

    return {
      note: orderResult.rows[0],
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
    client: PoolClient,
    companyId: string,
    rawPayload: unknown,
  ): Promise<DebitNote> {
    const payload = DebitNotePayloadSchema.parse(
      rawPayload,
    ) as DebitNotePayload;

    this.validatePayload(payload);
    await ensureDnLineSiteColumn(client);

    // const client = await pool.connect();

    // try {
    //   await client.query("BEGIN");
    const note = payload.debitNote;

    const seqResult = await client.query(
      `SELECT get_next_sequence($1, $2) AS code`,
      [companyId, "purchase_return"],
    );
    const debitNoteNo = seqResult.rows[0].code;

    const supplierResult = await client.query(
      `SELECT id FROM parties WHERE id = $1 AND company_id = $2`,
      [note.supplier_id, companyId],
    );
    if (!supplierResult.rows.length) throw new Error("Supplier not found");

    const supplierPostingGroupId =
      note.supplier_posting_group_id || note.purchase_posting_group_id || null;

    const vatBusinessPostingGroupId =
      note.vat_business_posting_group_id || null;

    const noteResult = await client.query(
      `
        INSERT INTO debit_notes (
          company_id, debit_note_no, supplier_id, supplier_no, supplier_name, pay_to_supplier_id, pay_to_supplier_no, 
          pay_to_supplier_name, warehouse_id, currency_id, purchaser, consignment_no, supp_order_no, link_to_so_no, 
          anonymous_supplier, order_date, req_receipt_date, receipt_date, expected_date, invoice_date, due_date,
          payable_bank, payable_bank_id, payment_terms, payment_terms_id, payment_method, payment_method_id,
          previous_code, contact, book_in_phone, book_in_contact, book_in_email, shipment_method_id,
          shipment_method, shipping_agent, shipment_ref_no, warehouse_booking_ref_no, supplier_booking_ref_no,
          reason, linked_po, exchange_rate, document_date, reference,
          freight_charges, shipment_date, delivery_date, delivery_time, notes, internal_notes,
          subtotal, tax_amount, total_amount, status, supplier_posting_group_id, vat_business_posting_group_id, apply_to_pi, apply_to_pi_id, created_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
          $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36,
          $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48, $49, $50, $51, $52, $53, $54, $55, $56, $57, now()
        )
        RETURNING *
        `,
      [
        companyId,
        debitNoteNo,

        note.supplier_id,
        note.supplier_no || null,
        note.supplier_name || null,

        note.pay_to_supplier_id || null,
        note.pay_to_supplier_no || null,
        note.pay_to_supplier_name || null,

        note.warehouse_id || null,
        note.currency_id || null,

        note.purchaser || null,
        note.consignment_no || null,
        note.supp_order_no || null,
        note.link_to_so_no || null,

        note.anonymous_supplier || false,

        note.order_date || null,
        note.req_receipt_date || null,
        note.receipt_date || null,
        note.expected_date || null,
        note.invoice_date || null,
        note.due_date || null,

        note.payable_bank || null,
        note.payable_bank_id || null,

        note.payment_terms || null,
        note.payment_terms_id || null,

        note.payment_method || null,
        note.payment_method_id || null,

        note.previous_code || null,
        note.contact || null,
        note.book_in_phone || null,
        note.book_in_contact || null,
        note.book_in_email || null,

        note.shipment_method_id || null,
        note.shipment_method || null,

        note.shipping_agent || null,
        note.shipment_ref_no || null,
        note.warehouse_booking_ref_no || null,
        note.supplier_booking_ref_no || null,

        // note.shipment_po_not_req || false,
        note.reason || null,
        note.linked_po || null,

        note.exchange_rate || 1,

        note.document_date || null,
        note.reference || null,

        note.freight_charges || 0,

        note.shipment_date || null,
        note.delivery_date || null,
        note.delivery_time || null,

        note.notes || null,
        note.internal_notes || null,

        note.subtotal || 0,
        note.tax_amount || 0,
        note.total_amount || 0,

        note.status || "draft",

        supplierPostingGroupId,
        vatBusinessPostingGroupId,

        note.apply_to_pi || null,
        note.apply_to_pi_id || null,
      ],
    );

    const createdNote = noteResult.rows[0];

    let lineNo = 10000;

    for (const line of payload.lines) {
      const createdLine = await this.insertLine(
        client,
        companyId,
        createdNote.id,
        line,
        lineNo,
      );

      // if (
      //   line.line_type === "ITEM" &&
      //   line.item_id &&
      //   line.allocations?.length
      // ) {

      const itemId = line.item_id;
      const warehouseId = line.warehouse_id;

      if (line.line_type === "ITEM") {
        if (!itemId) {
          throw new Error("Item is required for ITEM lines");
        }

        if (!warehouseId) {
          throw new Error("Warehouse is required for ITEM lines");
        }

        if (Number(line.quantity || 0) <= 0) {
          throw new Error("Item quantity must be greater than zero");
        }

        if (line.allocations?.length) {
          if (!createdLine.id) {
            throw new Error("Debit note line ID is missing");
          }
          await this.saveLineAllocations(
            client,
            companyId,
            createdNote.id,
            createdLine.id,
            itemId,
            warehouseId,
            line.allocations,
          );
        }
      }

      lineNo += 10000;
    }

    if (payload.primary_address) {
      await this.insertAddress(
        client,
        createdNote.id,
        payload.primary_address,
        companyId,
      );
    }

    if (payload.billing_address) {
      await this.insertAddress(
        client,
        createdNote.id,
        payload.billing_address,
        companyId,
      );
    }
    if (payload.shipping_address) {
      await this.insertAddress(
        client,
        createdNote.id,
        payload.shipping_address,
        companyId,
      );
    }

    // await client.query("COMMIT");
    return createdNote;
    // } catch (err) {
    //   await client.query("ROLLBACK");
    //   throw err;
    // } finally {
    //   // client.release();
    // }
  }

  static async update(
    client: PoolClient,
    companyId: string,
    id: string,
    rawPayload: unknown,
  ): Promise<DebitNoteLineUI[]> {
    // console.log('rawPayload ==== ',rawPayload);
    const payload = DebitNotePayloadSchema.parse(
      rawPayload,
    ) as DebitNotePayload;

    this.validatePayload(payload);
    await ensureDnLineSiteColumn(client);

    const existingResult = await client.query(
      `SELECT status, is_posted FROM debit_notes WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      [id, companyId],
    );

    if (!existingResult.rows.length) throw new Error("Debit note not found");

    if (existingResult.rows[0].is_posted) {
      throw new Error("Posted debit notes cannot be modified");
    }

    const note = payload.debitNote;

    const supplierPostingGroupId =
      note.supplier_posting_group_id || note.purchase_posting_group_id || null;

    const vatBusinessPostingGroupId =
      note.vat_business_posting_group_id || null;

    await client.query(
      `
      UPDATE debit_notes
      SET
        supplier_id = $1, supplier_no = $2, supplier_name=$3, pay_to_supplier_id=$4, 
        pay_to_supplier_no=$5, pay_to_supplier_name=$6, warehouse_id = $7, currency_id = $8,
        purchaser = $9, consignment_no = $10, supp_order_no = $11, link_to_so_no = $12,
        anonymous_supplier = $13, order_date = $14, req_receipt_date = $15, receipt_date = $16,
        expected_date = $17, invoice_date = $18, due_date = $19, payable_bank = $20,
        payable_bank_id = $21, payment_terms = $22, payment_terms_id = $23, payment_method = $24,
        payment_method_id = $25, previous_code = $26, contact = $27, book_in_phone = $28,
        book_in_contact = $29, book_in_email = $30, shipment_method_id = $31, shipment_method = $32,
        shipping_agent = $33, shipment_ref_no = $34, warehouse_booking_ref_no = $35,
        supplier_booking_ref_no = $36,  reason = $37, linked_po = $38,
        exchange_rate = $39, document_date = $40, reference = $41, freight_charges = $42,
        shipment_date = $43, delivery_date = $44, delivery_time = $45, notes = $46,
        internal_notes = $47, subtotal = $48, tax_amount = $49, total_amount = $50, status = $51,
        supplier_posting_group_id=$52, vat_business_posting_group_id=$53,
        apply_to_pi=$54, apply_to_pi_id=$55,
        updated_at = now()
      WHERE id = $56 AND company_id = $57
      `,
      [
        note.supplier_id,
        note.supplier_no || null,
        note.supplier_name || null,

        note.pay_to_supplier_id || null,
        note.pay_to_supplier_no || null,
        note.pay_to_supplier_name || null,

        note.warehouse_id || null,
        note.currency_id || null,

        note.purchaser || null,
        note.consignment_no || null,
        note.supp_order_no || null,
        note.link_to_so_no || null,

        note.anonymous_supplier || false,

        note.order_date || null,
        note.req_receipt_date || null,
        note.receipt_date || null,
        note.expected_date || null,
        note.invoice_date || null,
        note.due_date || null,

        note.payable_bank || null,
        note.payable_bank_id || null,

        note.payment_terms || null,
        note.payment_terms_id || null,

        note.payment_method || null,
        note.payment_method_id || null,

        note.previous_code || null,
        note.contact || null,

        note.book_in_phone || null,
        note.book_in_contact || null,
        note.book_in_email || null,

        note.shipment_method_id || null,
        note.shipment_method || null,

        note.shipping_agent || null,
        note.shipment_ref_no || null,
        note.warehouse_booking_ref_no || null,
        note.supplier_booking_ref_no || null,

        // note.shipment_po_not_req || false,
        note.reason || null,
        note.linked_po || null,

        note.exchange_rate || 1,

        note.document_date || null,
        note.reference || null,

        note.freight_charges || 0,

        note.shipment_date || null,
        note.delivery_date || null,
        note.delivery_time || null,

        note.notes || null,
        note.internal_notes || null,

        note.subtotal || 0,
        note.tax_amount || 0,
        note.total_amount || 0,

        note.status || "draft",

        supplierPostingGroupId,
        vatBusinessPostingGroupId,

        note.apply_to_pi || null,
        note.apply_to_pi_id || null,

        id,
        companyId,
      ],
    );

    // Current lines (full rows: unchanged lines are not rewritten)
    const existingLinesResult = await client.query<DebitNoteLineUI & { id: string }>(
      `
        SELECT *
        FROM debit_note_lines
        WHERE debit_note_id = $1
          AND company_id = $2
          AND is_deleted = false
        `,
      [id, companyId],
    );

    const existingLines = new Map(existingLinesResult.rows.map((row) => [String(row.id), row]));
    const incomingLineIds = new Set(payload.lines.map((x) => x.id).filter(Boolean).map(String));

    // Remove deleted lines (and their draft allocations) in one statement each
    const removedIds = [...existingLines.keys()].filter((existingId) => !incomingLineIds.has(existingId));
    if (removedIds.length) {
      await client.query(
        `UPDATE debit_note_lines SET is_deleted = true, updated_at = NOW()
          WHERE id = ANY($1::uuid[]) AND company_id = $2`,
        [removedIds, companyId],
      );
      await StockReservationService.releaseLines(client, companyId, "DEBIT_NOTE", removedIds);
    }

    // Draft (not yet dispatched) allocations of the kept lines, in one query
    const keptIds = [...existingLines.keys()].filter((existingId) => incomingLineIds.has(existingId));
    const draftsByLine = new Map<string, { id: string; source: string; qty: number }[]>();
    if (keptIds.length) {
      const drafts = await StockReservationService.lineReservations(client, companyId, "DEBIT_NOTE", keptIds);
      for (const row of drafts) {
        const list = draftsByLine.get(row.document_line_id) ?? [];
        list.push({ id: row.id, source: row.layer_id, qty: row.open_quantity });
        draftsByLine.set(row.document_line_id, list);
      }
    }

    let lineNo = 10000;
    const updatedLines: DebitNoteLineUI[] = [];

    for (const line of payload.lines) {
      let savedLine: DebitNoteLineUI;
      const existing = line.id ? existingLines.get(String(line.id)) : undefined;

      // Every stored value already equal: no UPDATE needed
      const lineUnchanged =
        !!existing &&
        sameText(existing.purchase_order_line_id, line.purchase_order_line_id) &&
        sameText(existing.purchase_invoice_line_id, line.purchase_invoice_line_id) &&
        sameText(existing.line_type, line.line_type) &&
        sameText(existing.item_id, line.item_id) &&
        sameText(existing.gl_account_id, line.gl_account_id) &&
        sameText(existing.description, line.description) &&
        sameText(existing.warehouse_id, line.warehouse_id) &&
        sameText(existing.warehouse_location_id, line.warehouse_location_id) &&
        sameText(existing.uom_id, line.uom_id) &&
        nearly(existing.quantity, line.quantity) &&
        nearly(existing.unit_cost, line.unit_cost) &&
        sameText(existing.discount_type, line.discount_type || "PERCENT") &&
        nearly(existing.discount_value, line.discount_value) &&
        nearly(existing.discount_amount, line.discount_amount) &&
        nearly(existing.vat_percent, line.vat_percent) &&
        nearly(existing.vat_amount, line.vat_amount) &&
        nearly(existing.net_amount, line.net_amount) &&
        nearly(existing.gross_amount, line.gross_amount) &&
        Number(existing.line_no) === lineNo &&
        sameText(existing.energy_site_id, line.energy_site_id);

      if (existing && lineUnchanged) {
        savedLine = existing;
      } else if (line.id) {
        const updateLineRes = await client.query(
          `
          UPDATE debit_note_lines
          SET
            purchase_order_line_id = $1, purchase_invoice_line_id=$2, line_type = $3, item_id = $4, gl_account_id = $5, description = $6,
            warehouse_id = $7, warehouse_location_id = $8, uom_id = $9, quantity = $10,
            unit_cost = $11, discount_type = $12, discount_value = $13, discount_amount = $14,
            vat_percent = $15, vat_amount = $16, net_amount = $17, gross_amount = $18,
            line_no = $19, energy_site_id = $23, updated_at = now()
          WHERE id = $20
              AND debit_note_id = $21
              AND company_id = $22
          RETURNING *
          `,
          [
            line.purchase_order_line_id || null,
            line.purchase_invoice_line_id || null,

            line.line_type,

            line.item_id || null,
            line.gl_account_id || null,

            line.description || null,

            line.warehouse_id || null,
            line.warehouse_location_id || null,

            line.uom_id || null,

            line.quantity || 0,
            line.unit_cost || 0,

            line.discount_type || "PERCENT",
            line.discount_value || 0,
            line.discount_amount || 0,

            line.vat_percent || 0,
            line.vat_amount || 0,

            line.net_amount || 0,
            line.gross_amount || 0,

            lineNo,

            line.id,
            id,
            companyId,
            line.energy_site_id || null,
          ],
        );

        if (!updateLineRes.rows.length) {
          throw new Error(`Debit note line ${line.id} not found`);
        }

        savedLine = updateLineRes.rows[0];
      } else {
        savedLine = await this.insertLine(client, companyId, id, line, lineNo);
      }

      // Handle allocations & validation safely within service boundary
      if (savedLine.line_type === "ITEM") {
        if (!savedLine.item_id)
          throw new Error(`Line ${lineNo / 10000}: Item is required.`);
        if (!savedLine.warehouse_id)
          throw new Error(`Line ${lineNo / 10000}: Warehouse is required.`);
        if (!savedLine.id) {
          throw new Error("Debit note line ID is missing");
        }

        const drafts = line.id ? (draftsByLine.get(String(line.id)) ?? []) : [];
        const sentAllocations = line.allocations ?? [];
        const allocationsSent = sentAllocations.length > 0;

        if (allocationsSent) {
          // Draft ids sent back resolve to their source allocation
          const sourceOfDraft = new Map(drafts.map((d) => [d.id, d.source]));
          const sentSignature = allocationSignature(
            sentAllocations.map((a) => {
              const key = String((a as { source_allocation_id?: string }).source_allocation_id || a.id || "");
              return { source: sourceOfDraft.get(key) ?? key, qty: Number(a.return_quantity ?? 0) };
            }),
          );

          // Same line, same allocations: nothing to check or rewrite
          if (lineUnchanged && sentSignature === allocationSignature(drafts)) {
            updatedLines.push(savedLine);
            lineNo += 10000;
            continue;
          }

          await StockDeAllocationValidationService.validate(client, companyId, {
            debit_note_line_id: savedLine.id,
            required_quantity: Number(savedLine.quantity || 0),
            allocations: sentAllocations,
          });

          await this.saveLineAllocations(
            client,
            companyId,
            id,
            savedLine.id,
            savedLine.item_id,
            savedLine.warehouse_id,
            sentAllocations,
          );
        } else {
          // No allocations sent: the stored draft allocations stay as they are. They are
          // still checked against the (possibly changed) line — before, they were checked
          // and then deleted.
          if (!(lineUnchanged && drafts.length)) {
            await StockDeAllocationValidationService.validate(client, companyId, {
              debit_note_line_id: savedLine.id,
              required_quantity: Number(savedLine.quantity || 0),
              // The validator reads the requested quantity from allocated_quantity
              allocations: drafts.map((d) => ({ id: d.source, allocated_quantity: d.qty, return_quantity: d.qty })) as never,
            });
          }
        }
      }

      updatedLines.push(savedLine);

      lineNo += 10000;
    }

    // Addresses: rewrite only when one of them changed
    const incomingAddresses = [payload.primary_address, payload.billing_address, payload.shipping_address].filter(
      (a): a is NonNullable<typeof a> => Boolean(a),
    );
    const storedAddresses = await client.query(
      `SELECT * FROM debit_note_addresses WHERE debit_note_id = $1 AND company_id = $2`,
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
        `DELETE FROM debit_note_addresses WHERE debit_note_id = $1`,
        [id],
      );

      for (const address of incomingAddresses) {
        await this.insertAddress(client, id, address, companyId);
      }
    }

    return updatedLines;
  }

  static async delete(companyId: string, id: string): Promise<void> {
    const existing = await pool.query(
      `SELECT is_posted FROM debit_notes WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    if (!existing.rows.length) throw new Error("Debit note not found");
    if (existing.rows[0].is_posted) {
      throw new Error("Cannot delete a posted debit note.");
    }

    // Its stock holds free the stock again (they have no foreign key to the note)
    await pool.query(
      `DELETE FROM stock_reservations
        WHERE company_id = $1 AND document_type = 'DEBIT_NOTE' AND document_id = $2
          AND consumed_quantity = 0`,
      [companyId, id],
    );

    await pool.query(
      `DELETE FROM debit_notes WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
  }

  private static async insertLine(
    client: PoolClient,
    companyId: string,
    debitNoteId: string,
    line: DebitNoteLine,
    lineNo: number,
  ): Promise<DebitNoteLine> {
    const res = await client.query(
      `
      INSERT INTO debit_note_lines (
        company_id, debit_note_id, purchase_order_line_id, purchase_invoice_line_id, line_no, line_type,
        item_id, gl_account_id, description, warehouse_id, 
        warehouse_location_id, uom_id, quantity, unit_cost,
        discount_type, discount_value, discount_amount,
        vat_percent, vat_amount, net_amount, gross_amount,
        energy_site_id,
        is_deleted, created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 
        $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, false, now()
      )
      RETURNING *
      `,
      [
        companyId,
        debitNoteId,

        line.purchase_order_line_id || null,
        line.purchase_invoice_line_id || null,

        lineNo,
        line.line_type,

        line.item_id || null,
        line.gl_account_id || null,
        line.description || null,

        line.warehouse_id || null,
        line.warehouse_location_id || null,

        line.uom_id || null,

        line.quantity || 0,
        line.unit_cost || 0,

        line.discount_type || "PERCENT",
        line.discount_value || 0,
        line.discount_amount || 0,

        line.vat_percent || 0,
        line.vat_amount || 0,

        line.net_amount || 0,
        line.gross_amount || 0,
        line.energy_site_id || null,
      ],
    );
    return res.rows[0];
  }

  private static async insertAddress(
    client: PoolClient,
    debitNoteId: string,
    address: DebitNoteAddress,
    companyId: string,
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO debit_note_addresses (
        debit_note_id, address_type, name, phone, email, 
        address_1, address_2, city, state, postcode, country, 
        contact_person, contact_name, company_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      `,
      [
        debitNoteId,
        address.address_type,
        address.name || null,
        address.phone || null,
        address.email || null,
        address.address_1 || null,
        address.address_2 || null,
        address.city || null,
        address.state || null,
        address.postcode || null,
        address.country || null,
        address.contact_person || null,
        address.contact_name || null,
        companyId,
      ],
    );
  }

  private static validatePayload(payload: DebitNotePayload): void {
    const note = payload.debitNote;

    if (!note.supplier_id) {
      throw new Error("Supplier parameter is required");
    }

    if (!payload.lines.length) {
      throw new Error("Debit note requires at least one line item");
    }

    for (const line of payload.lines) {
      if (line.line_type !== "ITEM") {
        continue;
      }

      if (!line.item_id) {
        throw new Error("Item is required for ITEM lines");
      }

      if (!line.warehouse_id) {
        throw new Error("Warehouse is required for ITEM lines");
      }

      const quantity = Number(line.quantity || 0);

      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error("Item quantity must be greater than zero");
      }

      const allocations = line.allocations || [];

      let allocationTotal = 0;

      for (const allocation of allocations) {
        const returnQuantity = Number(allocation.return_quantity ?? 0);

        if (!Number.isFinite(returnQuantity)) {
          throw new Error(`Invalid return quantity for item ${line.item_id}`);
        }

        if (returnQuantity < 0) {
          throw new Error("Return quantity cannot be negative");
        }

        if (returnQuantity > 0 && !allocation.id) {
          throw new Error(
            "Each return allocation must reference a source inventory allocation",
          );
        }

        allocationTotal += returnQuantity;
      }

      if (allocationTotal > quantity + 0.000001) {
        throw new Error(
          `Return allocation (${allocationTotal}) exceeds debit note quantity (${quantity})`,
        );
      }
    }
  }

  static async recalculateStatus(
    client: PoolClient,
    debitNoteId: string,
  ): Promise<void> {
    const result = await client.query(
      `
      SELECT
          quantity,
          COALESCE(returned_quantity, 0)
            AS returned_quantity,
          COALESCE(cancelled_quantity, 0)
            AS cancelled_quantity
      FROM debit_note_lines
      WHERE debit_note_id = $1 AND is_deleted = false AND line_type = 'ITEM'
      `,
      [debitNoteId],
    );

    const lines = result.rows;
    if (!lines.length) return;

    let fullyReturned = true;
    let partiallyReturned = false;

    for (const line of lines) {
      const qty = Number(line.quantity || 0);

      const returned = Number(line.returned_quantity || 0);

      const cancelled = Number(line.cancelled_quantity || 0);

      const processed = returned + cancelled;

      if (processed > 0) {
        partiallyReturned = true;
      }

      if (processed < qty) {
        fullyReturned = false;
      }

      // const returned =
      //   Number(line.returned_quantity || 0) + Number(line.cancelled_quantity);

      // if (returned > 0) partiallyReturned = true;
      // if (returned < qty) fullyReturned = false;
    }

    const status = fullyReturned
      ? "dispatched"
      : partiallyReturned
        ? "partial_dispatched"
        : "open";

    await client.query(
      `UPDATE debit_notes SET status = $1, is_dispatched = $2, updated_at = NOW() WHERE id = $3`,
      [status, fullyReturned || partiallyReturned, debitNoteId],
    );
  }

  static async updateReturnedQuantity(
    client: PoolClient,
    debitNoteLineId: string,
    returnedQty: number,
  ): Promise<void> {
    if (returnedQty <= 0) {
      return;
    }

    await client.query(
      `
      UPDATE debit_note_lines
      SET
        returned_quantity =
          COALESCE(returned_quantity, 0) + $1,

        remaining_quantity =
          GREATEST(
            quantity
            - (
              COALESCE(returned_quantity, 0)
              + $1
              + COALESCE(cancelled_quantity, 0)
            ),
            0
          ),

        updated_at = NOW()

      WHERE id = $2
      `,
      [returnedQty, debitNoteLineId],
    );
  }

  /**
   * Shipment lines for the open quantity of debit note lines: one per open hold, carrying
   * its stock layer, so the outbound returns exactly the stock picked in the modal (and the
   * hold is consumed). Stock must be allocated before it is returned.
   */
  static async buildDispatchLines(
    client: PoolClient,
    companyId: string,
    lines: {
      id: string;
      line_no?: number | string | null;
      item_id: string;
      warehouse_id: string | null;
      quantity: number | string;
      returned_quantity: number | string | null;
      unit_cost: number | string | null;
      discount_amount: number | string | null;
    }[],
    fallbackWarehouseId?: string | null,
  ): Promise<StockDispatchLine[]> {
    if (!lines.length) return [];

    const holds = await StockReservationService.lineReservations(
      client,
      companyId,
      "DEBIT_NOTE",
      lines.map((l) => String(l.id)),
    );
    const byLine = new Map<string, typeof holds>();
    for (const h of holds) {
      const list = byLine.get(h.document_line_id) ?? [];
      list.push(h);
      byLine.set(h.document_line_id, list);
    }

    const out: StockDispatchLine[] = [];
    for (const line of lines) {
      const lineQty = Number(line.quantity || 0);
      let open = lineQty - Number(line.returned_quantity || 0);
      if (open <= 0.000001) continue;

      // Unit cost net of the line discount (as before)
      const discountPerUnit = Number(line.discount_amount || 0) / (lineQty || 1);
      const unitCost = Number(line.unit_cost || 0) - discountPerUnit;
      const base = {
        debit_note_line_id: String(line.id),
        item_id: line.item_id,
        warehouse_id: String(line.warehouse_id || fallbackWarehouseId || ""),
        unit_cost: unitCost,
      };

      for (const h of byLine.get(String(line.id)) ?? []) {
        const take = Math.min(h.open_quantity, open);
        if (take <= 0.000001) continue;
        open -= take;
        out.push({
          ...base,
          line_no: out.length + 1,
          location_id: h.location_id || undefined,
          batch_no: h.batch_no || undefined,
          bin_code: h.serial_no || undefined,
          serial_no: h.serial_no || undefined,
          expiry_date: h.expiry_date || undefined,
          date_received: h.date_received || undefined,
          prod_date: h.prod_date || undefined,
          quantity: Number(take.toFixed(6)),
          inbound_entry_id: h.layer_id,
          reservation_id: h.id,
        });
        if (open <= 0.000001) break;
      }

      if (open > 0.000001) {
        const rowNo = line.line_no ? Math.round(Number(line.line_no) / 10000) : lines.indexOf(line) + 1;
        throw new Error(
          `Line ${rowNo}: the stock to return is not fully allocated (${Number(open.toFixed(6))} left). ` +
            "Allocate the stock and save the debit note before shipping it.",
        );
      }
    }
    return out;
  }

  /**
   * Saves the stock a debit note line returns (the de-allocation modal's picks), one hold
   * per stock layer, checked against the shared availability under the item's stock lock.
   */
  static async saveLineAllocations(
    client: PoolClient,
    companyId: string,
    debitNoteId: string,
    debitNoteLineId: string,
    itemId: string,
    warehouseId: string,
    allocations: StockDeAllocationRecord[],
  ): Promise<void> {
    const lineResult = await client.query(
      `SELECT id, line_no, quantity, COALESCE(returned_quantity, 0) AS returned_quantity
         FROM debit_note_lines
        WHERE id = $1 AND debit_note_id = $2 AND company_id = $3 AND is_deleted = false
        FOR UPDATE`,
      [debitNoteLineId, debitNoteId, companyId],
    );
    const line = lineResult.rows[0];
    if (!line) throw new Error("Debit note line not found.");
    // Stock already shipped back on this line: its holds are managed by the shipment
    if (Number(line.returned_quantity || 0) > 0) return;

    const picks = (allocations || []).map((a) => {
      const rec = a as unknown as Record<string, unknown>;
      return {
        layer_id: String(rec.source_allocation_id || rec.inbound_entry_id || rec.id || ""),
        quantity: Number(rec.return_quantity ?? rec.allocated_quantity ?? 0),
      };
    });

    await StockReservationService.saveLineReservations(
      client,
      companyId,
      {
        type: "DEBIT_NOTE",
        id: debitNoteId,
        lineId: debitNoteLineId,
        itemId,
        warehouseId,
        label: `Line ${Math.round(Number(line.line_no || 0) / 10000) || ""}`.trim(),
      },
      picks,
      { maxQuantity: Number(line.quantity || 0) },
    );
  }

  /**
   * 2. POST INVOICE (Financial Posting / G/L Ledger Generation)
   * Creates G/L Entries (Debit Supplier Payable, Credit Return/Purchase Account & VAT Account).
   */
  static async post(companyId: string, debitNoteId: string) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const dnResult = await client.query(
        `SELECT id, debit_note_no, supplier_id, subtotal, tax_amount, total_amount, is_posted, status 
         FROM debit_notes 
         WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [debitNoteId, companyId],
      );

      if (!dnResult.rows.length) throw new Error("Debit note not found.");
      const note = dnResult.rows[0];

      if (note.is_posted) throw new Error("Debit note is already posted.");

      // Generate GL Entry Header Sequence
      const seqResult = await client.query(
        `SELECT get_next_sequence($1, 'gl_entry') AS code`,
        [companyId],
      );
      const glHeaderNo = seqResult.rows[0].code;

      // Create General Ledger Header Entry
      const glHeaderRes = await client.query(
        `INSERT INTO gl_entries (
           company_id, entry_no, document_type, document_no, posting_date, created_at
         ) VALUES ($1, $2, 'DEBIT_NOTE', $3, CURRENT_DATE, now())
         RETURNING id`,
        [companyId, glHeaderNo, note.debit_note_no],
      );
      const glHeaderId = glHeaderRes.rows[0].id;

      // 1. DEBIT: Payable Account (Reduce Liability to Supplier for Total Amount)
      const supplierRes = await client.query(
        `SELECT payable_gl_account_id FROM parties WHERE id = $1 AND company_id = $2`,
        [note.supplier_id, companyId],
      );
      const supplierPayableGlId = supplierRes.rows[0]?.payable_gl_account_id;

      if (supplierPayableGlId) {
        await client.query(
          `INSERT INTO gl_entry_lines (
             company_id, gl_entry_id, gl_account_id, debit, credit, description
           ) VALUES ($1, $2, $3, $4, 0, $5)`,
          [
            companyId,
            glHeaderId,
            supplierPayableGlId,
            note.total_amount,
            `Debit Note ${note.debit_note_no} - Supplier Refund`,
          ],
        );
      }

      // 2. CREDIT: Purchase Returns / Expense GL Account for Subtotal
      const linesResult = await client.query(
        `SELECT gl_account_id, net_amount, description 
         FROM debit_note_lines 
         WHERE debit_note_id = $1 AND is_deleted = false`,
        [debitNoteId],
      );

      for (const line of linesResult.rows) {
        if (line.gl_account_id && Number(line.net_amount) > 0) {
          await client.query(
            `INSERT INTO gl_entry_lines (
               company_id, gl_entry_id, gl_account_id, debit, credit, description
             ) VALUES ($1, $2, $3, 0, $4, $5)`,
            [
              companyId,
              glHeaderId,
              line.gl_account_id,
              line.net_amount,
              line.description || `Debit Note Line`,
            ],
          );
        }
      }

      // Update Debit Note Header Status
      await client.query(
        `UPDATE debit_notes 
         SET is_posted = true, posted_at = now(), status = 'posted', updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [debitNoteId, companyId],
      );

      await client.query("COMMIT");
      return {
        success: true,
        message: "Debit note posted to G/L successfully.",
      };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

}

// 🌟 FIX: Join with debit_note_lines to look up by PO ID and select correct columns
// const allocationsResult = await pool.query(
//   `
//   SELECT DISTINCT
//       ia.id,
//       ia.debit_note_line_id,
//       ia.purchase_order_line_id,
//       ia.purchase_invoice_line_id,
//       ia.item_id,
//       ia.warehouse_id,
//       ia.warehouse_location_id AS location_id,
//       wl.title AS location_name,
//       ia.allocated_quantity AS quantity,
//       ia.batch_no,
//       ia.bin_code,
//       TO_CHAR(ia.expiry_date,'YYYY-MM-DD') AS expiry_date,
//       TO_CHAR(ia.created_at,'YYYY-MM-DD') AS date_received
//   FROM inventory_allocations ia
//   LEFT JOIN warehouse_locations wl ON wl.id = ia.warehouse_location_id
//   INNER JOIN debit_note_lines dnl
//     ON (ia.debit_note_line_id = dnl.id OR
//     (ia.purchase_order_line_id IS NOT NULL AND ia.purchase_order_line_id = dnl.purchase_order_line_id) OR
//     (ia.purchase_invoice_line_id IS NOT NULL AND ia.purchase_invoice_line_id = dnl.purchase_invoice_line_id)
//     )
//   WHERE dnl.debit_note_id = $1 AND ia.company_id = $2 AND ia.status = 'ACTIVE'
//   `,
//   [id, companyId],
// );

/* 
const linesWithAllocations = linesResult.rows.map((line) => {
      const lineAllocations = allocationsResult.rows
        .filter((alloc) => {
          if (
            alloc.debit_note_line_id &&
            alloc.debit_note_line_id === line.id
          ) {
            return true;
          }
          if (
            line.purchase_invoice_line_id &&
            alloc.purchase_invoice_line_id === line.purchase_invoice_line_id
          ) {
            return true;
          }
          if (
            line.purchase_order_line_id &&
            alloc.purchase_order_line_id === line.purchase_order_line_id
          ) {
            return true;
          }
          return false;
        })
        .map((alloc) => ({
          id: alloc.id,
          date_received: alloc.date_received || "",
          prod_date: "",
          expiry_date: alloc.expiry_date || "",
          batch_no: alloc.batch_no || "",
          bin_code: alloc.bin_code || "",
          location_id: alloc.location_id || "",
          location_name: alloc.location_name || "",
          allocated_quantity: Number(alloc.quantity) || 0,
          return_quantity: Number(alloc.quantity) || 0,
        }));

      const totalAllocated = lineAllocations.reduce(
        (sum, a) => sum + a.allocated_quantity,
        0,
      );

      return {
        ...line,
        allocations: lineAllocations,
        initialAllocations: lineAllocations,
        is_allocated:
          lineAllocations.length > 0 &&
          totalAllocated === Number(line.quantity),
      };
    });
*/

// Map the accurate database properties to your frontend modal structures safely
// const linesWithAllocations = linesResult.rows.map((line) => {
//   const lineAllocations = allocationsResult.rows
//     .filter(
//       (alloc) =>
//         alloc.debit_note_line_id === line.id ||
//         (line.purchase_order_line_id &&
//           alloc.purchase_order_line_id === line.purchase_order_line_id) ||
//         (line.purchase_invoice_line_id &&
//           alloc.purchase_invoice_line_id === line.purchase_invoice_line_id),
//     )
//     .map((alloc) => ({
//       id: alloc.id,
//       date_received: alloc.date_received || "",
//       prod_date: "",
//       expiry_date: alloc.expiry_date || "",
//       batch_no: alloc.batch_no || "",
//       bin_code: alloc.bin_code || "",
//       location_id: alloc.location_id || "",
//       location_name: alloc.location_name || "",
//       quantity: Number(alloc.quantity) || 0,
//     }));

//   return {
//     ...line,
//     allocations: lineAllocations,
//     initialAllocations: lineAllocations,
//     is_allocated:
//       lineAllocations.length > 0 &&
//       lineAllocations.reduce((sum, a) => sum + a.quantity, 0) ===
//         Number(line.quantity),
//   };
// });
/* static async get(companyId: string, id: string) {
    const noteResult = await pool.query(
      `SELECT * FROM debit_notes WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );

    if (!noteResult.rows.length) return null;

    const linesResult = await pool.query(
      `
      SELECT dnl.*
      FROM debit_note_lines dnl
      WHERE dnl.debit_note_id = $1 AND dnl.is_deleted = false
      ORDER BY dnl.line_no
      `,
      [id],
    );

    const addressResult = await pool.query(
      `SELECT * FROM debit_note_addresses WHERE debit_note_id = $1`,
      [id],
    );

    return {
      note: noteResult.rows[0],
      lines: linesResult.rows,
      billing_address:
        addressResult.rows.find((x) => x.address_type === "billing") || null,
      shipping_address:
        addressResult.rows.find((x) => x.address_type === "shipping") || null,
    };
  } */
