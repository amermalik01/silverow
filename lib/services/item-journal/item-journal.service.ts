// lib/services/item-journal/item-journal.service.ts

import { StockReservationService } from "@/lib/services/inventory/stock-reservation.service";
import { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { assertInboundTracking } from "@/lib/services/inventory/item-tracking.service";
import { ensureJournalNotesColumn } from "@/lib/services/journal.service";

import { ItemJournalValidationService } from "./item-journal-validation.service";
import type {
  ItemJournalLineInput,
  ItemJournalPayload,
} from "./item-journal-validation.service";

export type { ItemJournalLineInput, ItemJournalPayload };

interface ItemJournalAllocationRow {
  id: string;
  journal_line_id: string;

  source_allocation_id: string | null;
  inbound_entry_id: string | null;

  item_id: string;
  warehouse_id: string;

  location_id: string | null;

  batch_no: string | null;
  bin_code: string | null;
  serial_no: string | null;

  expiry_date: string | null;

  quantity: number;
  unit_cost: number;
  total_cost: number;

  status: string;
}

export interface ColumnFilter {
  value?: string | number | boolean | null;
  matchMode?: string;
}

export type TableColumnFilters = Record<
  string,
  ColumnFilter | string | number | undefined
>;

export interface ItemJournalListFilters {
  status?: "posted" | "unposted";
  source: string;
  page?: number;
  limit?: number;
  filters?: TableColumnFilters;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export class ItemJournalService {
  static async list(companyId: string, filters: ItemJournalListFilters) {
    const page = filters.page || 1;
    const limit = filters.limit || 50;
    const offset = (page - 1) * limit;

    const values: (string | number)[] = [companyId, filters.source];
    let whereConditions = `WHERE j.company_id = $1 AND j.source = $2`;

    if (filters.status === "posted") {
      whereConditions += ` AND j.is_posted = true`;
    } else if (filters.status === "unposted") {
      whereConditions += ` AND j.is_posted = false`;
    }

    // Dynamic Column Filtering support safely typed without 'any'
    if (filters.filters) {
      // Allowed column whitelist to prevent SQL injection via keys
      const allowedColumns = new Set([
        "entry_no",
        "entry_date",
        "posted_at",
        "reference",
        "description",
        "posted_by",
      ]);

      Object.entries(filters.filters).forEach(([colKey, filterVal]) => {
        if (
          !allowedColumns.has(colKey) ||
          filterVal === undefined ||
          filterVal === null
        ) {
          return;
        }

        // Handle both simple primitive values and { value: "..." } objects from PrimeReact/DataTables
        const extractedValue =
          typeof filterVal === "object" && "value" in filterVal
            ? filterVal.value
            : filterVal;

        if (
          extractedValue !== undefined &&
          extractedValue !== null &&
          extractedValue !== ""
        ) {
          values.push(`%${String(extractedValue)}%`);
          whereConditions += ` AND j.${colKey}::text ILIKE $${values.length}`;
        }
      });
    }

    // Dynamic Sorting safely guarded
    const validSortColumns: Record<string, string> = {
      entry_no: "j.entry_no",
      entry_date: "j.entry_date",
      posted_at: "j.posted_at",
    };
    const sortColumn = validSortColumns[filters.sortBy || ""] || "j.entry_no";
    const orderDirection =
      filters.sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";

    // 2. Fetch paginated data
    values.push(limit, offset);
    const dataQuery = `
        SELECT 
          j.id,
          j.entry_no,
          j.entry_date,
          j.posted_at,
          j.reference,
          j.description,
          j.is_posted,
          j.posted_by,
          COUNT(*) OVER()::int AS total_count
        FROM journal_entries j
        ${whereConditions}
        ORDER BY ${sortColumn} ${orderDirection}
        LIMIT $${values.length - 1} OFFSET $${values.length}
      `;

    // console.log("dataQuery ==== ", dataQuery);
    // console.log("values ==== ", values);

    const result = await pool.query(dataQuery, values);
    // Total from the same query (a page past the end has no rows: count it separately then)
    let total = Number(result.rows[0]?.total_count ?? 0);
    if (!result.rows.length && offset > 0) {
      const countResult = await pool.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM journal_entries j ${whereConditions}`,
        values.slice(0, values.length - 2),
      );
      total = countResult.rows[0]?.total || 0;
    }
    for (const row of result.rows) delete (row as Record<string, unknown>).total_count;

    return {
      rows: result.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
  /**
   * Create a new Item Journal draft.
   *
   * IMPORTANT:
   * This method does NOT modify inventory.
   */
  static async create(companyId: string, payload: ItemJournalPayload) {
    if (payload.notes !== undefined) await ensureJournalNotesColumn();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const seqResult = await client.query(
        `SELECT public.get_next_sequence($1, $2) AS sequence_code`,
        [companyId, "item_journal"],
      );
      const sequenceCode = seqResult.rows[0].sequence_code;

      const normalized = ItemJournalValidationService.normalizePayload(payload);

      /**
       * create() is for creating a journal.
       * If the caller wants posting, posting is performed
       * separately by ItemJournalPostingService.
       */
      normalized.is_posted = false;

      ItemJournalValidationService.validatePayload(normalized, {
        requireAllocations: false,
      });

      const journal = await this.createJournalHeader(
        client,
        companyId,
        sequenceCode,
        normalized,
      );

      if (payload.notes !== undefined) {
        await client.query(`UPDATE journal_entries SET notes = $1 WHERE id = $2 AND company_id = $3`, [
          payload.notes?.trim() || null,
          journal.id,
          companyId,
        ]);
      }

      for (let index = 0; index < normalized.lines.length; index++) {
        const line = normalized.lines[index];

        const journalLine = await this.insertItemJournalLine(
          client,
          companyId,
          journal.id,
          line,
          index + 1,
        );

        await this.saveItemJournalAllocations(
          client,
          companyId,
          journal.id,
          journalLine.id,
          line,
        );
      }

      await this.assertNewSerials(client, companyId, normalized.lines, journal.id);

      // The saved journal, read in the same transaction (no second connection)
      const saved = await this.getByIdWithClient(client, companyId, journal.id);
      await client.query("COMMIT");
      return saved;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Update an existing unposted Item Journal.
   *
   * Only what changed is written: lines are matched by journal_line_id (kept / changed /
   * new / removed), and a line's allocations and stock holds are rewritten only when they
   * changed. (Every save used to delete and re-insert all lines, allocations and holds,
   * giving the lines new ids and re-running the GL entry-number trigger for each.)
   *
   * Posted journals cannot be modified.
   */
  static async update(
    companyId: string,
    journalId: string,
    payload: ItemJournalPayload,
  ) {
    if (payload.notes !== undefined) await ensureJournalNotesColumn();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT id, is_posted, source FROM journal_entries WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [journalId, companyId],
      );
      if (!existing.rows.length) throw new Error("Item journal not found");
      const journal = existing.rows[0];
      if (journal.source !== "ITEM_JOURNAL") throw new Error("Target journal is not an item journal");
      if (journal.is_posted) throw new Error("Posted item journal cannot be modified");

      const normalized = ItemJournalValidationService.normalizePayload(payload);
      normalized.is_posted = false;
      ItemJournalValidationService.validatePayload(normalized, { requireAllocations: false });

      // Stored lines and their allocations
      const storedLines = await client.query(
        `SELECT id::text AS id, line_no, account_id::text AS account_id, debit, credit,
                item_id::text AS item_id, description, warehouse_id::text AS warehouse_id,
                location_id::text AS location_id, quantity, uom, unit_cost
           FROM journal_entry_lines
          WHERE journal_id = $1 AND company_id = $2`,
        [journalId, companyId],
      );
      const storedById = new Map(storedLines.rows.map((r) => [String(r.id), r]));

      const storedAllocations = await client.query(
        `SELECT journal_line_id::text AS journal_line_id, inbound_entry_id::text AS inbound_entry_id,
                warehouse_location_id::text AS location_id, batch_no,
                COALESCE(NULLIF(BTRIM(serial_no), ''), NULLIF(BTRIM(bin_code), '')) AS serial_no,
                TO_CHAR(expiry_date, 'YYYY-MM-DD') AS expiry_date,
                TO_CHAR(date_received, 'YYYY-MM-DD') AS date_received,
                TO_CHAR(prod_date, 'YYYY-MM-DD') AS prod_date,
                allocated_quantity
           FROM inventory_allocations
          WHERE company_id = $1 AND journal_line_id = ANY($2::uuid[])`,
        [companyId, [...storedById.keys()]],
      );
      const storedSig = new Map<string, string[]>();
      for (const a of storedAllocations.rows) {
        const list = storedSig.get(String(a.journal_line_id)) ?? [];
        list.push(
          allocationSignature({
            inbound: a.inbound_entry_id,
            location: a.location_id,
            batch: a.batch_no,
            serial: a.serial_no,
            expiry: a.expiry_date,
            received: a.date_received,
            prod: a.prod_date,
            qty: a.allocated_quantity,
          }),
        );
        storedSig.set(String(a.journal_line_id), list);
      }

      type Work = { line: ItemJournalLineInput; lineNo: number; id: string | null; rewriteAllocations: boolean };
      const work: Work[] = normalized.lines.map((line, index) => {
        const id = line.journal_line_id && storedById.has(String(line.journal_line_id)) ? String(line.journal_line_id) : null;
        const incomingSig = (line.allocations ?? [])
          .filter((a) => Number(a.quantity || 0) > 0)
          .map((a) =>
            allocationSignature({
              inbound: line.transaction_type === "Negative Entry" ? a.inbound_entry_id || a.source_allocation_id : null,
              location: a.location_id || line.location_id,
              batch: a.batch_no,
              serial: a.serial_no || a.bin_code,
              expiry: a.expiry_date,
              received: a.date_received,
              prod: a.prod_date,
              qty: a.quantity,
            }),
          )
          .sort()
          .join("|");
        const stored = id ? storedById.get(id) : null;
        const sameKind =
          !!stored &&
          String(stored.item_id) === String(line.item_id) &&
          String(stored.warehouse_id) === String(line.warehouse_id) &&
          (Number(stored.debit) > Number(stored.credit) || (Number(stored.debit) === 0 && Number(stored.credit) === 0)
            ? line.transaction_type === "Positive Entry"
            : line.transaction_type === "Negative Entry");
        const sameAllocations = !!id && incomingSig === (storedSig.get(id) ?? []).sort().join("|");
        return { line, lineNo: index + 1, id, rewriteAllocations: !(sameKind && sameAllocations) };
      });

      // Removed lines: their allocations, holds and the lines themselves
      const keptIds = new Set(work.map((w) => w.id).filter(Boolean) as string[]);
      const removedIds = [...storedById.keys()].filter((id) => !keptIds.has(id));

      // Free every line whose allocations change before saving any, so stock moved from one
      // line to another of this journal isn't counted twice
      const freeIds = [...removedIds, ...work.filter((w) => w.id && w.rewriteAllocations).map((w) => w.id as string)];
      if (freeIds.length) {
        await client.query(
          `DELETE FROM inventory_allocations WHERE company_id = $1 AND journal_line_id = ANY($2::uuid[])`,
          [companyId, freeIds],
        );
        await StockReservationService.releaseLines(client, companyId, "ITEM_JOURNAL", freeIds);
      }
      if (removedIds.length) {
        await client.query(
          `DELETE FROM journal_entry_lines WHERE company_id = $1 AND journal_id = $2 AND id = ANY($3::uuid[])`,
          [companyId, journalId, removedIds],
        );
      }

      // Header
      await client.query(
        `UPDATE journal_entries
            SET entry_date = $1, reference = $2, description = $3, updated_at = NOW()
          WHERE id = $4 AND company_id = $5 AND source = 'ITEM_JOURNAL'`,
        [normalized.entry_date, normalized.reference || null, normalized.description || null, journalId, companyId],
      );
      if (payload.notes !== undefined) {
        await client.query(`UPDATE journal_entries SET notes = $1 WHERE id = $2 AND company_id = $3`, [
          payload.notes?.trim() || null,
          journalId,
          companyId,
        ]);
      }

      // Kept lines: rewrite only when a value changed; new lines: insert
      for (const w of work) {
        const { line, lineNo } = w;
        let lineId = w.id;
        if (lineId) {
          const stored = storedById.get(lineId)!;
          const isPositive = line.transaction_type === "Positive Entry";
          const debit = isPositive ? Number(line.amount || 0) : 0;
          const credit = isPositive ? 0 : Number(line.amount || 0);
          const changed =
            Number(stored.line_no) !== lineNo ||
            String(stored.account_id ?? "") !== String(line.balancing_account_id ?? "") ||
            Math.abs(Number(stored.debit) - debit) > 0.004 ||
            Math.abs(Number(stored.credit) - credit) > 0.004 ||
            String(stored.item_id ?? "") !== String(line.item_id ?? "") ||
            String(stored.description ?? "") !== String(line.item_description ?? "") ||
            String(stored.warehouse_id ?? "") !== String(line.warehouse_id ?? "") ||
            String(stored.location_id ?? "") !== String(line.location_id ?? "") ||
            Math.abs(Number(stored.quantity) - Number(line.quantity || 0)) > 0.0000005 ||
            String(stored.uom ?? "") !== String(line.uom || "Pcs") ||
            Math.abs(Number(stored.unit_cost) - Number(line.cost_per_unit || 0)) > 0.0000005;
          if (changed) {
            await client.query(
              `UPDATE journal_entry_lines
                  SET line_no = $3, account_id = $4, debit = $5, credit = $6, item_id = $7, description = $8,
                      warehouse_id = $9, location_id = $10, quantity = $11, uom = $12, unit_cost = $13
                WHERE id = $1 AND company_id = $2`,
              [
                lineId,
                companyId,
                lineNo,
                line.balancing_account_id,
                debit,
                credit,
                line.item_id,
                line.item_description,
                line.warehouse_id,
                line.location_id,
                Number(line.quantity || 0),
                line.uom || "Pcs",
                Number(line.cost_per_unit || 0),
              ],
            );
          }
        } else {
          const inserted = await this.insertItemJournalLine(client, companyId, journalId, line, lineNo);
          lineId = String(inserted.id);
        }

        if (!w.id || w.rewriteAllocations) {
          await this.saveItemJournalAllocations(client, companyId, journalId, lineId, line);
        }
      }

      await this.assertNewSerials(client, companyId, normalized.lines, journalId);

      const saved = await this.getByIdWithClient(client, companyId, journalId);
      await client.query("COMMIT");
      return saved;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Serial numbers a positive entry brings into stock must be new: not repeated within the
   * journal, and not already in stock for the item.
   */
  static async assertNewSerials(
    client: Pick<PoolClient, "query">,
    companyId: string,
    lines: ItemJournalLineInput[],
    journalId?: string | null,
  ): Promise<void> {
    // Batch / serial rules of each item (items.tracking_type)
    await assertInboundTracking(
      client,
      companyId,
      lines.flatMap((line, index) =>
        line.transaction_type !== "Positive Entry" || !line.item_id
          ? []
          : (line.allocations ?? []).map((a) => ({
              itemId: String(line.item_id),
              quantity: Number(a.quantity || 0),
              batchNo: a.batch_no,
              serialNo: a.serial_no || a.bin_code,
              label: `Line ${index + 1}`,
            })),
      ),
    );

    const seen = new Map<string, number>();
    const wanted: { item: string; serial: string; lineNo: number }[] = [];
    lines.forEach((line, index) => {
      if (line.transaction_type !== "Positive Entry") return;
      for (const a of line.allocations ?? []) {
        const serial = String(a.serial_no || a.bin_code || "").trim();
        if (!serial || Number(a.quantity || 0) <= 0) continue;
        const key = `${line.item_id}|${serial.toUpperCase()}`;
        if (seen.has(key)) {
          throw new Error(`Line ${index + 1}: serial number ${serial} is also on line ${seen.get(key)}.`);
        }
        seen.set(key, index + 1);
        wanted.push({ item: String(line.item_id), serial, lineNo: index + 1 });
      }
    });
    if (!wanted.length) return;

    const { rows } = await client.query<{ item_id: string; serial: string }>(
      `SELECT DISTINCT ile.item_id::text AS item_id,
              UPPER(COALESCE(NULLIF(BTRIM(ile.serial_no), ''), NULLIF(BTRIM(ile.bin_code), ''))) AS serial
         FROM inventory_ledger_entries ile
        WHERE ile.company_id = $1
          AND ile.direction = 'IN'
          AND ile.remaining_quantity > 0
          AND ile.item_id = ANY($2::uuid[])
          AND UPPER(COALESCE(NULLIF(BTRIM(ile.serial_no), ''), NULLIF(BTRIM(ile.bin_code), ''))) = ANY($3::text[])
          AND ($4::uuid IS NULL OR ile.reference_id IS DISTINCT FROM $4::uuid)`,
      [companyId, [...new Set(wanted.map((w) => w.item))], [...new Set(wanted.map((w) => w.serial.toUpperCase()))], journalId ?? null],
    );
    const inStock = new Set(rows.map((r) => `${r.item_id}|${r.serial}`));
    for (const w of wanted) {
      if (inStock.has(`${w.item}|${w.serial.toUpperCase()}`)) {
        throw new Error(`Line ${w.lineNo}: serial number ${w.serial} is already in stock for this item.`);
      }
    }
  }

  /**
   * Get one Item Journal with lines and allocations.
   */
  static async getById(companyId: string, journalId: string) {
    const client = await pool.connect();

    try {
      return await this.getByIdWithClient(client, companyId, journalId);
    } finally {
      client.release();
    }
  }

  /**
   * Internal version that can participate in an existing transaction.
   */
  static async getByIdWithClient(
    client: PoolClient,
    companyId: string,
    journalId: string,
  ) {
    const headerResult = await client.query(
      `
      SELECT *
      FROM journal_entries
      WHERE id = $1
        AND company_id = $2
        AND source = 'ITEM_JOURNAL'
      `,
      [journalId, companyId],
    );

    if (!headerResult.rows.length) {
      throw new Error("Item journal not found");
    }

    const linesResult = await client.query(
      `
      SELECT
        l.*,
        i.item_code,
        i.name AS item_name,
        COALESCE(i.tracking_type, 'NONE') AS tracking_type,
        a.code AS account_code,
        a.name AS account_name
      FROM journal_entry_lines l
      LEFT JOIN items i ON i.id = l.item_id AND i.company_id = l.company_id
      LEFT JOIN chart_of_accounts a
        ON a.id = l.account_id AND a.company_id = l.company_id
      WHERE l.journal_id = $1
        AND l.company_id = $2
      ORDER BY
        l.line_no ASC,
        l.created_at ASC
      `,
      [journalId, companyId],
    );

    const allocationsResult = await client.query(
      `
      SELECT
        ia.id,
        ia.journal_line_id,

        ia.source_allocation_id,
        ia.inbound_entry_id,

        ia.item_id,
        ia.warehouse_id,

        ia.warehouse_location_id AS location_id,

        wl.title AS location_name,

        ia.batch_no,
        ia.bin_code,
        COALESCE(NULLIF(BTRIM(ia.serial_no), ''), ia.bin_code) AS serial_no,

        -- ia.expiry_date,

        ia.allocated_quantity AS quantity,

        ia.unit_cost,
        ia.total_cost,

        ia.status,

        TO_CHAR(
          ia.date_received,
          'YYYY-MM-DD'
        ) AS date_received,

        TO_CHAR(
          ia.prod_date,
          'YYYY-MM-DD'
        ) AS prod_date,

        TO_CHAR(
          ia.expiry_date,
          'YYYY-MM-DD'
        ) AS expiry_date

      FROM inventory_allocations ia
      LEFT JOIN warehouse_locations wl ON wl.id = ia.warehouse_location_id
      INNER JOIN journal_entry_lines jel ON ia.journal_line_id = jel.id AND jel.company_id = ia.company_id
      WHERE ia.company_id = $1
        AND jel.journal_id = $2
      ORDER BY ia.created_at ASC
      `,
      [companyId, journalId],
    );

    const allocations: ItemJournalAllocationRow[] = allocationsResult.rows.map(
      (row) => ({
        id: String(row.id),

        journal_line_id: String(row.journal_line_id),

        // Negative entries: the stock layer is the source (matches the modal's stock rows)
        source_allocation_id: row.source_allocation_id
          ? String(row.source_allocation_id)
          : row.inbound_entry_id
            ? String(row.inbound_entry_id)
            : null,

        inbound_entry_id: row.inbound_entry_id
          ? String(row.inbound_entry_id)
          : null,

        item_id: String(row.item_id),

        warehouse_id: String(row.warehouse_id),

        location_id: row.location_id ? String(row.location_id) : null,

        batch_no: row.batch_no ? String(row.batch_no) : null,

        bin_code: row.bin_code ? String(row.bin_code) : null,

        serial_no: row.serial_no ? String(row.serial_no) : null,

        date_received: row.date_received || "",

        prod_date: row.prod_date || "",

        expiry_date: row.expiry_date || "",

        quantity: Number(row.quantity || 0),

        unit_cost: Number(row.unit_cost || 0),

        total_cost: Number(row.total_cost || 0),

        status: String(row.status),
      }),
    );

    const allocationMap = new Map<string, ItemJournalAllocationRow[]>();

    for (const allocation of allocations) {
      const key = allocation.journal_line_id;

      if (!allocationMap.has(key)) {
        allocationMap.set(key, []);
      }

      allocationMap.get(key)!.push(allocation);
    }

    const lines = linesResult.rows.map((line) => ({
      ...line,

      allocations: allocationMap.get(String(line.id)) || [],
    }));

    return {
      journal: headerResult.rows[0],
      lines,
    };
  }

  /**
   * Create journal header.
   */
  private static async createJournalHeader(
    client: PoolClient,
    companyId: string,
    entryNo: string,
    payload: ItemJournalPayload,
  ) {
    const result = await client.query(
      `
      INSERT INTO journal_entries (
        company_id,
        entry_no,
        entry_date,
        reference,
        description,
        journal_type,
        source,
        is_posted,
        created_at,
        updated_at
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        'ITEM_JOURNAL',
        'ITEM_JOURNAL',
        false,
        NOW(),
        NOW()
      )
      RETURNING *
      `,
      [
        companyId,
        entryNo,
        payload.entry_date,
        payload.reference || null,
        payload.description || null,
      ],
    );

    return result.rows[0];
  }

  /**
   * Insert generic journal-entry line.
   *
   * The Item Journal transaction type is represented by
   * debit/credit direction:
   *
   * Positive Entry -> debit balancing account
   * Negative Entry -> credit balancing account
   */
  private static async insertItemJournalLine(
    client: PoolClient,
    companyId: string,
    journalId: string,
    line: ItemJournalLineInput,
    lineNo: number,
  ) {
    const isPositive = line.transaction_type === "Positive Entry";

    const debit = isPositive ? Number(line.amount || 0) : 0;

    const credit = isPositive ? 0 : Number(line.amount || 0);

    const result = await client.query(
      `
      INSERT INTO journal_entry_lines (
        company_id,
        journal_id,
        line_no,
        account_id,

        debit,
        credit,

        item_id,
        description,

        warehouse_id,
        location_id,

        quantity,
        uom,
        unit_cost,

        created_at
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,

        $5,
        $6,

        $7,
        $8,
        $9,

        $10,
        $11,

        $12,
        $13,

        NOW()
      )
      RETURNING *
      `,
      [
        companyId,
        journalId,
        lineNo,
        line.balancing_account_id,

        debit,
        credit,

        line.item_id,
        line.item_description,

        line.warehouse_id,
        line.location_id,

        Number(line.quantity || 0),
        line.uom || "Pcs",
        Number(line.cost_per_unit || 0),
      ],
    );

    return result.rows[0];
  }

  /**
   * Save stock allocations.
   *
   * IMPORTANT:
   * This only creates allocation records.
   * It does NOT change inventory balances.
   */

  private static async saveItemJournalAllocations(
    client: PoolClient,
    companyId: string,
    journalId: string,
    journalLineId: string,
    line: ItemJournalLineInput,
  ): Promise<void> {
    const allocations = line.allocations || [];

    for (const allocation of allocations) {
      const quantity = Number(allocation.quantity || 0);

      if (quantity <= 0) {
        continue;
      }

      const unitCost = Number(allocation.unit_cost ?? line.cost_per_unit ?? 0);

      const totalCost = Number((quantity * unitCost).toFixed(2));

      const isNegative = line.transaction_type === "Negative Entry";

      /* 

        // 'ALLOCATED', */

      await client.query(
        `
      INSERT INTO inventory_allocations (
        company_id,

        outbound_entry_id,
        inbound_entry_id,
        source_allocation_id,

        journal_line_id,

        item_id,
        warehouse_id,
        warehouse_location_id,

        batch_no,
        bin_code,
        expiry_date,
        date_received,
        prod_date,

        allocated_quantity,
        unit_cost,
        total_cost,

        status,
        created_at
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,

        $6,
        $7,
        $8,

        $9,
        $10,
        $11,
        $12,
        $13,

        $14,
        $15,
        $16,

        'ACTIVE',
        NOW()
      )
      `,
        [
          companyId,

          null,

          // A negative entry takes stock from one stock layer (the source row of the
          // allocation modal is that layer); it is held in stock_reservations below
          isNegative ? allocation.inbound_entry_id || allocation.source_allocation_id || null : null,

          null,

          journalLineId,

          line.item_id,
          line.warehouse_id,

          allocation.location_id || line.location_id || null,

          allocation.batch_no || null,

          allocation.bin_code || allocation.serial_no || null,

          allocation.expiry_date || null,

          allocation.date_received || null,

          allocation.prod_date || null,

          quantity,
          unitCost,
          totalCost,
        ],
      );
    }
  
    // Stock a negative entry will write off is held until the journal is posted, so no
    // other document can take it meanwhile
    if (line.transaction_type === "Negative Entry" && line.item_id && line.warehouse_id) {
      await StockReservationService.saveLineReservations(
        client,
        companyId,
        {
          type: "ITEM_JOURNAL",
          id: journalId,
          lineId: journalLineId,
          itemId: String(line.item_id),
          warehouseId: String(line.warehouse_id),
          label: `Item journal line (${line.item_no || "item"})`,
        },
        allocations.map((a) => ({
          layer_id: String(a.inbound_entry_id || a.source_allocation_id || ""),
          quantity: Number(a.quantity || 0),
        })),
        { maxQuantity: Number(line.quantity || 0) },
      );
    }
  }
}

/** One allocation as a comparable string (layer, location, batch, serial, dates, quantity). */
function allocationSignature(a: {
  inbound?: string | null;
  location?: string | null;
  batch?: string | null;
  serial?: string | null;
  expiry?: string | null;
  received?: string | null;
  prod?: string | null;
  qty: unknown;
}): string {
  const t = (v: unknown) => String(v ?? "").trim();
  const d = (v: unknown) => t(v).slice(0, 10);
  return [
    t(a.inbound),
    t(a.location),
    t(a.batch).toUpperCase(),
    t(a.serial).toUpperCase(),
    d(a.expiry),
    d(a.received),
    d(a.prod),
    Number(a.qty || 0).toFixed(6),
  ].join("~");
}
