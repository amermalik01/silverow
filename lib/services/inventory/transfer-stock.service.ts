// lib/services/inventory/transfer-stock.service.ts

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import {
  ensureTransferAllocationSchema,
  loadTransferAllocations,
  moveTransferStock,
  saveTransferAllocations,
  type TransferAllocationInput,
  type TransferLineForAllocation,
} from "./transfer-stock-allocation.service";

export interface CreateTransferDTO {
  transferNo?: string;
  transferDate: string | Date;
  warehouseFromId: string;
  warehouseToId: string;
  inTransitCode: string;
  poNo?: string;
  shippingAgent?: string;
  shippingCharge?: number;
  /** Notes on the transfer (transfer_headers.notes). */
  notes?: string;
  lines: Array<{
    itemId: string;
    itemCode: string;
    qty: number;
    uom: string;
    fromLocationId: string;
    toLocationId: string;
    /** Stock picked in the allocation modal (stock ledger layers and quantities). */
    allocations?: TransferAllocationInput[];
  }>;
}

export interface TransferColumnFilter {
  value?: string | number | boolean | null;
  matchMode?: string;
}

export type TransferTableColumnFilters = Record<
  string,
  TransferColumnFilter | string | number | boolean | undefined
>;

export interface TransferListFilters {
  status: "all" | "posted" | "unposted";
  page?: number;
  limit?: number;
  filters?: TransferTableColumnFilters;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface TransferHeaderRow {
  id: string;
  transfer_no: string;
  transfer_date: string | Date;

  warehouse_from_id: string;
  warehouse_to_id: string;

  warehouse_from_name?: string | null;
  warehouse_to_name?: string | null;

  in_transit_code: string | null;

  shipping_charge: number | string;

  is_posted: boolean;

  created_at?: string | Date;
  updated_at?: string | Date;

  posted_at?: string | Date | null;
  posted_by?: string | null;

  description?: string | null;
}

export interface PaginatedTransfersResult {
  rows: TransferHeaderRow[];

  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface TransferHeaderRow {
  id: string;
  transfer_no: string;
  transfer_date: string | Date;
  warehouse_from_id: string;
  warehouse_to_id: string;
  in_transit_code: string | null;
  shipping_charge: number | string;
  is_posted: boolean;
  created_at?: string | Date;
  updated_at?: string | Date;
  posted_at?: string | Date | null;
}

export interface PaginatedTransfersResult {
  rows: TransferHeaderRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/** transfer_headers.notes is newer than the table: add it once per server process. */
let notesReady: Promise<void> | null = null;
export function ensureTransferNotesColumn(): Promise<void> {
  notesReady ??= pool
    .query(`ALTER TABLE public.transfer_headers ADD COLUMN IF NOT EXISTS notes TEXT`)
    .then(() => undefined)
    .catch((err) => {
      notesReady = null;
      throw err;
    });
  return notesReady;
}

export class TransferStockService {
  /**
   * DataTable-compatible Stock Transfer listing.
   *
   * Supports:
   * - company isolation
   * - posted/unposted/all status
   * - column filtering
   * - server-side sorting
   * - server-side pagination
   * - warehouse names
   */
  static async list(
    companyId: string,
    filters: TransferListFilters,
  ): Promise<PaginatedTransfersResult> {
    const page = Math.max(1, Math.floor(filters.page ?? 1));

    const limit = Math.min(100, Math.max(1, Math.floor(filters.limit ?? 50)));

    const offset = (page - 1) * limit;

    /*
     * ------------------------------------------------------------
     * Base query
     * ------------------------------------------------------------
     */

    const values: Array<string | number | boolean> = [companyId];

    let whereConditions = `
    WHERE h.company_id = $1
  `;

    /*
     * ------------------------------------------------------------
     * Lifecycle status
     * ------------------------------------------------------------
     */

    if (filters.status === "posted") {
      whereConditions += `
      AND h.is_posted = true
    `;
    } else if (filters.status === "unposted") {
      whereConditions += `
      AND h.is_posted = false
    `;
    }

    /*
     * ------------------------------------------------------------
     * Column filtering
     * ------------------------------------------------------------
     *
     * IMPORTANT:
     * Never directly interpolate DataTable column names.
     *
     * Only columns explicitly allowed here can participate
     * in filtering.
     */
    const allowedFilterColumns: Record<string, string> = {
      transfer_no: "h.transfer_no",
      transfer_date: "h.transfer_date",

      warehouse_from_name: "wf.name",
      warehouse_to_name: "wt.name",

      warehouse_from_id: "h.warehouse_from_id",
      warehouse_to_id: "h.warehouse_to_id",

      in_transit_code: "h.in_transit_code",
      shipping_charge: "h.shipping_charge",

      posted_at: "h.posted_at",
      posted_by: "h.posted_by",
    };

    if (filters.filters) {
      for (const [columnKey, filterValue] of Object.entries(filters.filters)) {
        const column = allowedFilterColumns[columnKey];

        if (!column) {
          continue;
        }

        if (filterValue === undefined || filterValue === null) {
          continue;
        }

        let extractedValue: string | number | boolean | null | undefined;

        if (
          typeof filterValue === "object" &&
          filterValue !== null &&
          "value" in filterValue
        ) {
          const value = filterValue.value;

          if (
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean" ||
            value === null ||
            value === undefined
          ) {
            extractedValue = value;
          } else {
            continue;
          }
        } else if (
          typeof filterValue === "string" ||
          typeof filterValue === "number" ||
          typeof filterValue === "boolean"
        ) {
          extractedValue = filterValue;
        } else {
          continue;
        }

        // if (
        //   typeof filterValue === "object" &&
        //   filterValue !== null &&
        //   "value" in filterValue
        // ) {
        //   extractedValue = filterValue.value;
        // } else {
        //   extractedValue = filterValue;
        // }

        if (
          extractedValue === undefined ||
          extractedValue === null ||
          extractedValue === ""
        ) {
          continue;
        }

        /*
         * Text-style filtering.
         *
         * Casting to text allows the same DataTable filter
         * behavior for transfer numbers, warehouse names,
         * transit code, etc.
         */
        values.push(`%${String(extractedValue)}%`);

        whereConditions += `
        AND ${column}::text ILIKE $${values.length}
      `;
      }
    }

    /*
     * ------------------------------------------------------------
     * Sorting
     * ------------------------------------------------------------
     *
     * Whitelist prevents SQL injection through sortBy.
     */
    const allowedSortColumns: Record<string, string> = {
      transfer_no: "h.transfer_no",
      transfer_date: "h.transfer_date",

      warehouse_from_name: "wf.name",
      warehouse_to_name: "wt.name",

      in_transit_code: "h.in_transit_code",
      shipping_charge: "h.shipping_charge",

      posted_at: "h.posted_at",
      posted_by: "h.posted_by",

      is_posted: "h.is_posted",
    };

    const sortColumn =
      allowedSortColumns[filters.sortBy ?? ""] ?? "h.transfer_date";

    const orderDirection =
      filters.sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    /*
     * ------------------------------------------------------------
     * Count
     * ------------------------------------------------------------
     */

    const countQuery = `
    SELECT COUNT(*)::int AS total
    FROM public.transfer_headers h

    LEFT JOIN public.warehouses wf
      ON wf.id = h.warehouse_from_id
      AND wf.company_id = h.company_id

    LEFT JOIN public.warehouses wt
      ON wt.id = h.warehouse_to_id
      AND wt.company_id = h.company_id

    ${whereConditions}
  `;

    const countResult = await pool.query<{ total: number }>(countQuery, values);

    const total = countResult.rows[0]?.total ?? 0;

    /*
     * ------------------------------------------------------------
     * Paginated data
     * ------------------------------------------------------------
     */

    const dataValues = [...values, limit, offset];

    const limitParameter = dataValues.length - 1;

    const offsetParameter = dataValues.length;

    const dataQuery = `
    SELECT
      h.id,
      h.transfer_no,
      h.transfer_date,

      h.warehouse_from_id,
      h.warehouse_to_id,

      wf.name AS warehouse_from_name,
      wt.name AS warehouse_to_name,

      h.in_transit_code,
      h.shipping_charge,

      h.is_posted,

      h.created_at,
      h.updated_at,

      h.posted_at,

      h.posted_by

    FROM public.transfer_headers h

    LEFT JOIN public.warehouses wf
      ON wf.id = h.warehouse_from_id
      AND wf.company_id = h.company_id

    LEFT JOIN public.warehouses wt
      ON wt.id = h.warehouse_to_id
      AND wt.company_id = h.company_id

    ${whereConditions}

    ORDER BY
      ${sortColumn} ${orderDirection},
      h.created_at DESC

    LIMIT $${limitParameter}
    OFFSET $${offsetParameter}
  `;

    const result = await pool.query<TransferHeaderRow>(dataQuery, dataValues);

    return {
      rows: result.rows,

      pagination: {
        page,
        limit,
        total,
        totalPages: total > 0 ? Math.ceil(total / limit) : 1,
      },
    };
  }

  static async getTransferById(companyId: string, id: string) {
    await ensureTransferNotesColumn();
    const headerResult = await pool.query(
      `SELECT * FROM public.transfer_headers WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    if (!headerResult.rows.length) return null;

    const linesResult = await pool.query(
      `
      SELECT
        tl.*,
        COALESCE(fl.title, '') AS from_location_name,
        COALESCE(tol.title, '') AS to_location_name,
        COALESCE(i.name, '') AS item_name
      FROM public.transfer_lines tl
      LEFT JOIN public.warehouse_locations fl ON fl.id = tl.from_location_id
      LEFT JOIN public.warehouse_locations tol ON tol.id = tl.to_location_id
      LEFT JOIN public.items i ON i.id = tl.item_id
      WHERE tl.transfer_id = $1
        AND tl.company_id = $2
      ORDER BY tl.id ASC
      `,
      [id, companyId],
    ).catch(() =>
      // Older schema without created_at / items join
      pool.query(`SELECT * FROM public.transfer_lines WHERE transfer_id = $1 AND company_id = $2 ORDER BY id ASC`, [id, companyId]),
    );

    const allocations = await loadTransferAllocations(companyId, id);

    return {
      transfer: headerResult.rows[0],
      lines: linesResult.rows.map((line) => ({
        ...line,
        allocations: allocations.get(String(line.id)) ?? [],
      })),
    };
  }

  /**
   * Phase 1: Create a simple Draft Transfer document (Unposted)
   */
  static async createDraftTransfer(companyId: string, data: CreateTransferDTO) {
    await ensureTransferNotesColumn();
    await ensureTransferAllocationSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      await this.validateTransfer(data);
      await this.validateLocations(client, companyId, data);

      const seqResult = await client.query(
        `SELECT public.get_next_sequence($1, $2) AS sequence_code`,
        [companyId, "transfer_stock"],
      );
      const sequenceCode = data.transferNo || seqResult.rows[0].sequence_code;

      const headerResult = await client.query(
        `
        INSERT INTO public.transfer_headers (
          company_id, transfer_no, transfer_date, warehouse_from_id, 
          warehouse_to_id, in_transit_code, po_no, shipping_agent, 
          shipping_charge, notes, is_posted
        ) 
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false)
        RETURNING *
        `,
        [
          companyId,
          sequenceCode,
          data.transferDate,
          data.warehouseFromId,
          data.warehouseToId,
          data.inTransitCode,
          data.poNo || null,
          data.shippingAgent || null,
          data.shippingCharge || 0,
          data.notes?.trim() || null,
        ],
      );
      const header = headerResult.rows[0];

      await this.writeLines(client, companyId, String(header.id), data);

      await client.query("COMMIT");
      return header;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Phase 2: Execute Posting Transaction (Locks layers and moves actual stock)
   */
  static async postTransfer(companyId: string, id: string, userId?: string) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Check current state row using pessimistic locking
      const transferCheck = await client.query(
        `SELECT * FROM public.transfer_headers WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [id, companyId],
      );

      if (!transferCheck.rows.length) {
        throw new Error("Transfer document record not found.");
      }
      const transfer = transferCheck.rows[0];

      if (transfer.is_posted)
        throw new Error("This stock transfer order has already been posted.");

      if (transfer.warehouse_from_id === transfer.warehouse_to_id) {
        throw new Error("Source and destination warehouses must be different.");
      }

      // const linesResult = await client.query(
      //   `SELECT * FROM public.transfer_lines WHERE transfer_id = $1`,
      //   [id],
      // );

      const linesResult = await client.query(
        `
        SELECT *
        FROM public.transfer_lines
        WHERE transfer_id = $1
          AND company_id = $2
        ORDER BY id
        FOR UPDATE
        `,
        [id, companyId],
      );

      if (linesResult.rows.length === 0) {
        throw new Error("Transfer has no lines to post.");
      }

      const dateResult = await client.query<{ d: string }>(
        `SELECT TO_CHAR(transfer_date, 'YYYY-MM-DD') AS d FROM public.transfer_headers WHERE id = $1 AND company_id = $2`,
        [id, companyId],
      );
      const postingDate = dateResult.rows[0]?.d;
      if (!postingDate) throw new Error("The transfer has no transfer date.");

      // Destination locations must belong to the destination warehouse
      for (const [index, line] of linesResult.rows.entries()) {
        const where = await client.query(
          `SELECT id::text AS id, warehouse_id::text AS warehouse_id FROM public.warehouse_locations WHERE id = ANY($1::uuid[]) AND company_id = $2`,
          [[line.from_location_id, line.to_location_id].filter(Boolean), companyId],
        );
        const wh = new Map(where.rows.map((r) => [r.id, r.warehouse_id]));
        if (wh.get(String(line.from_location_id)) !== String(transfer.warehouse_from_id)) {
          throw new Error(`Line ${index + 1}: the From location is not in the source warehouse.`);
        }
        if (wh.get(String(line.to_location_id)) !== String(transfer.warehouse_to_id)) {
          throw new Error(`Line ${index + 1}: the To location is not in the destination warehouse.`);
        }
      }

      // Move the allocated stock layers (value-preserving; no G/L entry)
      await moveTransferStock(client, {
        companyId,
        transferId: String(transfer.id),
        transferNo: String(transfer.transfer_no ?? ""),
        postingDate,
        warehouseFromId: String(transfer.warehouse_from_id),
        warehouseToId: String(transfer.warehouse_to_id),
        userId: userId ?? null,
        lines: linesResult.rows.map((line, index) => ({
          id: String(line.id),
          lineNo: index + 1,
          item_id: String(line.item_id),
          item_code: String(line.item_code ?? ""),
          qty: Number(line.qty),
          uom: line.uom ?? null,
          from_location_id: String(line.from_location_id ?? ""),
          to_location_id: String(line.to_location_id ?? ""),
        })),
      });

      const postedResult = await client.query(
        `
        UPDATE public.transfer_headers
        SET
          is_posted = true,
          posted_at = NOW(),
          posted_by = $1,
          updated_at = NOW()
        WHERE id = $2
          AND company_id = $3
          AND is_posted = false
        RETURNING id
        `,
        [userId ?? null, id, companyId],
      );

      if (!postedResult.rows.length) {
        throw new Error("Transfer could not be marked as posted.");
      }

      await client.query("COMMIT");
      return { id, transfer_no: transfer.transfer_no, status: "POSTED" };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  // Add this inside the TransferStockService class in app/services/inventory/transfer-stock.service.ts

  /**
   * Phase 1.5: Update an existing Unposted Draft Transfer document and overwrite lines cleanly
   */
  static async updateDraftTransfer(
    companyId: string,
    id: string,
    data: CreateTransferDTO,
  ) {
    await ensureTransferNotesColumn();
    await ensureTransferAllocationSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      await this.validateTransfer(data);
      await this.validateLocations(client, companyId, data);

      // 1. Pessimistically check validation permissions on target header draft row
      const checkResult = await client.query(
        `SELECT is_posted FROM public.transfer_headers WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [id, companyId],
      );

      if (!checkResult.rows.length) {
        throw new Error("Target transfer order document was not found.");
      }
      if (checkResult.rows[0].is_posted) {
        throw new Error(
          "Cannot modify this transfer order because it has already been locked and posted.",
        );
      }

      // 2. Update Header configurations
      const headerUpdateQuery = `
      UPDATE public.transfer_headers
      SET 
        transfer_date = $1,
        warehouse_from_id = $2,
        warehouse_to_id = $3,
        in_transit_code = $4,
        po_no = $5,
        shipping_agent = $6,
        shipping_charge = $7,
        notes = $10,
        updated_at = NOW()
      WHERE id = $8 AND company_id = $9
      RETURNING *
    `;
      const headerResult = await client.query(headerUpdateQuery, [
        data.transferDate,
        data.warehouseFromId,
        data.warehouseToId,
        data.inTransitCode,
        data.poNo || null,
        data.shippingAgent || null,
        data.shippingCharge || 0,
        id,
        companyId,
        data.notes?.trim() || null,
      ]);

      // 3. Atomically drop the old stale line items before re-mapping
      await client.query(
        `DELETE FROM public.transfer_lines WHERE transfer_id = $1 AND company_id = $2`,
        [id, companyId],
      );

      // 4. Write the lines again with their stock allocations
      await this.writeLines(client, companyId, id, data);

      await client.query("COMMIT");
      return headerResult.rows[0];
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /** Insert the lines of a draft and save their stock allocations. */
  private static async writeLines(client: PoolClient, companyId: string, transferId: string, data: CreateTransferDTO) {
    const forAllocation: TransferLineForAllocation[] = [];
    for (const [index, line] of data.lines.entries()) {
      const inserted = await client.query<{ id: string }>(
        `
        INSERT INTO public.transfer_lines (
          company_id, transfer_id, item_id, item_code, qty, uom, from_location_id, to_location_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id
        `,
        [companyId, transferId, line.itemId, line.itemCode, line.qty, line.uom, line.fromLocationId, line.toLocationId],
      );
      forAllocation.push({
        lineId: String(inserted.rows[0].id),
        lineNo: index + 1,
        itemId: line.itemId,
        itemCode: line.itemCode,
        qty: Number(line.qty),
        fromLocationId: line.fromLocationId,
        allocations: Array.isArray(line.allocations) ? line.allocations : [],
      });
    }
    await saveTransferAllocations(client, companyId, transferId, data.warehouseFromId, forAllocation);
  }

  /** From locations must be in the source warehouse and To locations in the destination one. */
  private static async validateLocations(client: PoolClient, companyId: string, data: CreateTransferDTO) {
    const ids = [...new Set(data.lines.flatMap((l) => [l.fromLocationId, l.toLocationId]).filter(Boolean))];
    if (!ids.length) return;
    const { rows } = await client.query(
      `SELECT id::text AS id, warehouse_id::text AS warehouse_id FROM public.warehouse_locations WHERE id = ANY($1::uuid[]) AND company_id = $2`,
      [ids, companyId],
    );
    const wh = new Map(rows.map((r) => [r.id, r.warehouse_id]));
    data.lines.forEach((line, index) => {
      if (wh.get(line.fromLocationId) !== String(data.warehouseFromId)) {
        throw new Error(`Line ${index + 1}: the From location is not in the source warehouse.`);
      }
      if (wh.get(line.toLocationId) !== String(data.warehouseToId)) {
        throw new Error(`Line ${index + 1}: the To location is not in the destination warehouse.`);
      }
    });
  }

  static async validateTransfer(data: CreateTransferDTO) {
    if (!data.warehouseFromId || !data.warehouseToId) {
      throw new Error("Source and destination warehouses are required.");
    }

    if (data.warehouseFromId === data.warehouseToId) {
      throw new Error("Source and destination warehouses must be different.");
    }

    if (!Array.isArray(data.lines) || data.lines.length === 0) {
      throw new Error("At least one transfer line is required.");
    }

    for (const line of data.lines) {
      if (!line.itemId) {
        throw new Error("Every transfer line must have an item.");
      }

      if (!Number.isFinite(line.qty) || line.qty <= 0) {
        throw new Error("Transfer quantity must be greater than zero.");
      }

      if (!line.fromLocationId || !line.toLocationId) {
        throw new Error(
          "Source and destination locations are required for every line.",
        );
      }
    }
  }
}
