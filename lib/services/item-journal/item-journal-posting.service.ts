// lib/services/item-journal/item-journal-posting.service.ts

import { ItemJournalService } from "./item-journal.service";
import { getInventorySystem } from "@/lib/services/inventory/inventory-settings.service";
import { StockReservationService } from "@/lib/services/inventory/stock-reservation.service";
import { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import { UnifiedInventoryEngineService } from "@/lib/services/inventory/unified-inventory-engine.service";
import { AccountResolutionService } from "@/lib/services/gl/account-resolution.service";

import { GLJournalSource } from "@/lib/services/gl/gl-posting.service";

import {
  ItemJournalLineInput,
  ItemJournalValidationService,
} from "./item-journal-validation.service";

type ItemJournalDbLine = {
  id: string;
  journal_id: string;

  account_id: string | null;

  debit: number | string | null;
  credit: number | string | null;

  item_id: string;
  item_code: string | null;
  item_description: string | null;

  warehouse_id: string;
  location_id: string | null;

  quantity: number | string | null;
  uom: string | null;
  cost_per_unit: number | string | null;

  line_no: number | string;
  created_at: Date | string;
};

interface ItemJournalAllocationDbRow {
  id: string;

  journal_id: string;
  journal_line_id: string;

  source_allocation_id: string | null;
  inbound_entry_id: string | null;

  item_id: string;
  warehouse_id: string;

  warehouse_location_id: string | null;

  location_id: string | null;

  batch_no: string | null;
  bin_code: string | null;
  serial_no: string | null;

  expiry_date: string | null;
  date_received?: string | null;
  prod_date?: string | null;

  allocated_quantity: number;

  unit_cost: number;
  total_cost: number;

  status: string;

  created_at: string;
}

type ItemJournalAllocationInput = NonNullable<
  ItemJournalLineInput["allocations"]
>[number];

export class ItemJournalPostingService {
  /**
   * Post an Item Journal.
   *
   * This is the ONLY service in this group that changes inventory.
   *
   * Transaction:
   *
   * BEGIN
   *   lock journal
   *   validate journal
   *   validate posting date
   *   load lines
   *   load allocations
   *   validate allocations
   *   create inventory movement
   *   mark allocations POSTED
   *   mark journal POSTED
   * COMMIT
   *
   * If anything fails, everything is rolled back.
   */
  static async post(companyId: string, journalId: string, userId?: string) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      /**
       * 1. Lock the journal.
       */
      const journalResult = await client.query(
        `
        SELECT
          *
        FROM journal_entries
        WHERE id = $1
          AND company_id = $2
          AND source = 'ITEM_JOURNAL'
        FOR UPDATE
        `,
        [journalId, companyId],
      );

      if (!journalResult.rows.length) {
        throw new Error("Item journal not found");
      }

      const journal = journalResult.rows[0];

      if (journal.is_posted) {
        throw new Error("Item journal has already been posted");
      }
      /**
       * 2. Posting date validation.
       */

      const postingDate = this.formatDate(journal.entry_date);

      const gateCheck = await validateLedgerPostingDate(companyId, postingDate);

      if (!gateCheck.allowed) {
        throw new Error(
          gateCheck.reason || "The journal date is locked for posting.",
        );
      }

      /**
       * 3. Load journal lines.
       */

      const linesResult = await client.query<ItemJournalDbLine>(
        `
          SELECT
            l.id,
            l.journal_id,
            l.account_id,
            l.debit,
            l.credit,
            l.item_id,
            i.item_code,
            l.description AS item_description,
            l.warehouse_id,
            l.location_id,
            l.quantity,
            l.uom,
            l.unit_cost AS cost_per_unit,
            l.line_no,
            l.created_at
          FROM journal_entry_lines l
          LEFT JOIN items i ON i.id = l.item_id AND i.company_id = l.company_id
          WHERE l.journal_id = $1
            AND l.company_id = $2
          ORDER BY
            l.line_no ASC,
            l.created_at ASC
          `,
        [journalId, companyId],
      );

      if (!linesResult.rows.length) {
        throw new Error("Item journal contains no lines");
      }

      /**
       * 4. Load allocations.
       */

      const allocationsResult = await client.query<ItemJournalAllocationDbRow>(
        `
          SELECT
            ia.id,
            jel.journal_id,
            ia.journal_line_id,
            ia.item_id,
            ia.warehouse_id,
            ia.warehouse_location_id,
            ia.allocated_quantity,
            ia.inbound_entry_id::text AS inbound_entry_id,
            ia.unit_cost,
            ia.total_cost,
            ia.date_received,
            ia.prod_date,
            ia.expiry_date,
            ia.batch_no,
            -- ia.bin_code AS serial_no,
            COALESCE(
              NULLIF(BTRIM(ia.serial_no), ''),
              NULLIF(BTRIM(ia.bin_code), '')
            ) AS serial_no,
            ia.status,
            ia.created_at
          FROM inventory_allocations ia
          LEFT JOIN journal_entry_lines as jel ON ia.journal_line_id = jel.id
          WHERE ia.journal_line_id IN (
                SELECT id 
                FROM journal_entry_lines 
                WHERE journal_id = $1 AND company_id = $2)
            AND ia.company_id = $2
          ORDER BY
            ia.created_at ASC
          `,
        [journalId, companyId],
      );

      /**
       * 5. Convert DB rows into posting lines.
       */
      const postingLines = this.buildPostingLines(
        linesResult.rows,
        allocationsResult.rows,
      );

      /**
       * 6. Validate complete journal posting payload.
       */
      const payload = {
        entry_date: postingDate,
        is_posted: true,
        lines: postingLines,
      };

      ItemJournalValidationService.validateForPosting(payload);

      // Serial numbers brought in must not be in stock already
      await ItemJournalService.assertNewSerials(client, companyId, postingLines, journalId);

      /**
       * 7. Post inventory using the SAME unified inventory engine
       *    used by Purchase Receipt.
       */

      // What the engine actually valued each journal line at (FIFO / LIFO layers, the
      // average cost or the standard cost): the GL is posted at this, not at the typed cost
      const actualCostByLine = new Map<string, number>();
      const addActualCost = (journalLineId: string | null | undefined, cost: number) => {
        const key = String(journalLineId ?? "");
        actualCostByLine.set(key, Number(((actualCostByLine.get(key) ?? 0) + Number(cost || 0)).toFixed(2)));
      };

      // Stock held by the negative lines (one hold per layer)
      const holds = await StockReservationService.lineReservations(
        client,
        companyId,
        "ITEM_JOURNAL",
        postingLines.map((l) => String(l.journal_line_id || "")).filter(Boolean),
      );

      for (const line of postingLines) {
        const quantity = Number(line.quantity || 0);

        if (quantity <= 0) {
          throw new Error(
            `Item journal line for item ${line.item_id} must have a quantity greater than zero.`,
          );
        }
        const isPositive = line.transaction_type === "Positive Entry";

        const allocations = line.allocations || [];

        if (allocations.length > 0) {
          let allocatedTotal = 0;

          for (const allocation of allocations) {
            const allocationQty = Number(allocation.quantity || 0);

            if (allocationQty <= 0) {
              continue;
            }

            allocatedTotal += allocationQty;

            const locationId =
              allocation.location_id || line.location_id || null;

            const trackingCode =
              allocation.serial_no?.trim() ||
              allocation.bin_code?.trim() ||
              null;

            const stockLine = {
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,

              location_id: locationId,

              batch_no: allocation.batch_no || null,
              bin_code: trackingCode,
              serial_no: trackingCode,
              
              expiry_date: allocation.expiry_date || null,

              quantity: allocationQty,

              unit_cost: Number(line.cost_per_unit || 0),

              // The stock layer picked in the modal (held for this line); no separate
              // source row any more
              source_allocation_id: null,

              inbound_entry_id: allocation.inbound_entry_id || null,

              reference_type: "ITEM_JOURNAL",
              reference_id: journalId,
              reference_line_id: line.journal_line_id || null,
            };

            if (isPositive) {
              addActualCost(
                line.journal_line_id,
                (
                  await UnifiedInventoryEngineService.processInboundStock(
                    client,
                    companyId,
                    postingDate,
                    "ITEM_JOURNAL_IN",
                    stockLine,
                  )
                ).totalCost,
              );
            } else {
              // The layer held for this line: its own holds don't block it
              const lineHolds = holds.filter(
                (h) =>
                  h.document_line_id === String(line.journal_line_id) &&
                  (!stockLine.inbound_entry_id || h.layer_id === stockLine.inbound_entry_id),
              );
              addActualCost(
                line.journal_line_id,
                (
                  await UnifiedInventoryEngineService.processOutboundStock(
                    client,
                    companyId,
                    postingDate,
                    "ITEM_JOURNAL_OUT",
                    { ...stockLine, reservation_ids: lineHolds.map((h) => h.id) },
                  )
                ).totalCost,
              );
              let toConsume = allocationQty;
              for (const h of lineHolds) {
                if (toConsume <= 0.000001) break;
                const take = Math.min(h.open_quantity, toConsume);
                if (take <= 0.000001) continue;
                await StockReservationService.consume(client, companyId, h.id, take);
                h.open_quantity = Number((h.open_quantity - take).toFixed(6));
                toConsume -= take;
              }
            }
          }

          /**
           * Prevent partially allocated journal lines from
           * silently changing inventory.
           */
          if (
            Number(allocatedTotal.toFixed(6)) !== Number(quantity.toFixed(6))
          ) {
            throw new Error(
              `Item journal line for item ${line.item_id} has allocated quantity ${allocatedTotal}, but journal quantity is ${quantity}.`,
            );
          }
        } else {
          const stockLine = {
            item_id: line.item_id,
            warehouse_id: line.warehouse_id,

            location_id: line.location_id || null,

            batch_no: null,
            serial_no: null,
            expiry_date: null,

            quantity,

            unit_cost: Number(line.cost_per_unit || 0),

            reference_type: "ITEM_JOURNAL",
            reference_id: journalId,

            reference_line_id: line.journal_line_id || null,
          };

          if (isPositive) {
            addActualCost(
              line.journal_line_id,
              (
                await UnifiedInventoryEngineService.processInboundStock(
                  client,
                  companyId,
                  postingDate,
                  "ITEM_JOURNAL_IN",
                  stockLine,
                )
              ).totalCost,
            );
          } else {
            addActualCost(
              line.journal_line_id,
              (
                await UnifiedInventoryEngineService.processOutboundStock(
                  client,
                  companyId,
                  postingDate,
                  "ITEM_JOURNAL_OUT",
                  stockLine,
                )
              ).totalCost,
            );
          }
        }
      }

      /**
       * 8. Mark allocations as POSTED.
       *
       * NOTE:
       * The Unified Inventory Engine creates its own
       * inventory_allocations rows for OUT transactions.
       *
       * Therefore this update is only for existing Item Journal
       * allocation records belonging to the journal.
       */

      await client.query(
        `
        UPDATE inventory_allocations
        SET
          status = 'POSTED'
        WHERE journal_line_id IN (
          SELECT id
          FROM journal_entry_lines
          WHERE journal_id = $1
            AND company_id = $2
        )
        AND company_id = $2
        `,
        [journalId, companyId],
      );

      /**
       * 9. Create GL ledger entries for the Item Journal.
       *
       * Item Journal itself is already represented by journal_entries.
       * Therefore we do NOT create another journal_entries header here.
       *
       * Positive Entry:
       *   DR Inventory
       *   CR Balancing Account
       *
       * Negative Entry:
       *   DR Balancing Account
       *   CR Inventory
       */
      // Perpetual: the adjustment posts to the GL now. Periodic: stock quantities and
      // cost layers change only; the inventory account follows at the period-end closing
      // stock valuation.
      if ((await getInventorySystem(client, companyId)) === "PERPETUAL") await this.createGlLedgerEntries(
        client,
        companyId,
        journalId,
        journal.entry_no,
        journal.reference,
        journal.currency_id,
        Number(journal.exchange_rate || 1),
        postingDate,
        postingLines,
        userId,
        actualCostByLine,
      );

      /**
       * 9. Finalize journal.
       */
      const updateResult = await client.query(
        `
          UPDATE journal_entries
          SET
            is_posted = true,
            posted_at = NOW(),
            posted_by = COALESCE($3::uuid, posted_by),
            updated_at = NOW()
          WHERE id = $1
            AND company_id = $2
            AND source = 'ITEM_JOURNAL'
            AND is_posted = false
          RETURNING *
          `,
        [journalId, companyId, userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : null],
      );

      if (!updateResult.rows.length) {
        throw new Error(
          "Item journal could not be finalized because it was already posted.",
        );
      }

      // Draft lines are saved without a GL entry number: they take theirs now, in line
      // order, from the company's counter (scripts/sql/2026-12-24_item_tracking_and_gl_entry_no.sql)
      await client.query(`SELECT public.assign_journal_line_entry_nos($1::uuid, $2::uuid)`, [companyId, journalId]);

      await client.query("COMMIT");

      return {
        success: true,
        id: journalId,
        journal: updateResult.rows[0],
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Convert DB journal lines + allocation rows into
   * ItemJournalLineInput objects.
   */
  private static buildPostingLines(
    dbLines: ItemJournalDbLine[],
    dbAllocations: ItemJournalAllocationDbRow[],
  ): ItemJournalLineInput[] {
    const allocationMap = new Map<string, ItemJournalAllocationDbRow[]>();

    for (const allocation of dbAllocations) {
      const key = String(allocation.journal_line_id);

      const existing = allocationMap.get(key);

      if (existing) {
        existing.push(allocation);
      } else {
        allocationMap.set(key, [allocation]);
      }
    }

    return dbLines.map((line) => {
      const debit = Number(line.debit || 0);
      const credit = Number(line.credit || 0);

      /**
       * Positive Entry was stored as debit.
       * Negative Entry was stored as credit.
       */
      const isPositive = debit > credit;

      const amount = isPositive ? debit : credit;

      const quantity = Number(line.quantity || 0);

      const costPerUnit = Number(line.cost_per_unit || 0);

      const allocations = allocationMap.get(String(line.id)) || [];

      const locationId = line.location_id;

      if (!locationId) {
        throw new Error(`Item journal line ${line.id} is missing a location.`);
      }

      const balancingAccountId = line.account_id;

      if (!balancingAccountId) {
        throw new Error(
          `Item journal line ${line.id} is missing a balancing account.`,
        );
      }

      return {
        journal_line_id: line.id,
        posting_date: undefined,

        transaction_type: isPositive ? "Positive Entry" : "Negative Entry",

        item_id: line.item_id,
        item_no: line.item_code || "",
        item_description: line.item_description || "",

        warehouse_id: line.warehouse_id,
        location_id: locationId,

        quantity,
        uom: line.uom || "Pcs",
        cost_per_unit: costPerUnit,

        amount,

        balancing_account_id: balancingAccountId,

        allocations: allocations.map(
          (allocation): ItemJournalAllocationInput => {
            const allocationLocationId =
              allocation.warehouse_location_id ??
              allocation.location_id ??
              locationId;

            if (!allocationLocationId) {
              throw new Error(
                `Item journal allocation ${allocation.id} is missing a location.`,
              );
            }

            return {
              location_id: allocationLocationId,
              date_received: this.formatOptionalDate(allocation.date_received),
              prod_date: this.formatOptionalDate(allocation.prod_date),
              expiry_date: this.formatOptionalDate(allocation.expiry_date),
              batch_no: allocation.batch_no ?? undefined,
              serial_no: allocation.serial_no ?? undefined,
              inbound_entry_id: allocation.inbound_entry_id ?? null,
              quantity: Number(allocation.allocated_quantity || 0),
            };
          },
        ),
      };
    });
  }

  private static formatOptionalDate(
    value: Date | string | null | undefined,
  ): string | undefined {
    if (value == null) {
      return undefined;
    }

    if (value instanceof Date) {
      return value.toISOString().split("T")[0];
    }

    const stringValue = String(value).trim();

    if (!stringValue) {
      return undefined;
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(stringValue)) {
      return stringValue;
    }

    const date = new Date(stringValue);

    if (Number.isNaN(date.getTime())) {
      throw new Error(`Invalid inventory allocation date: ${stringValue}`);
    }

    return date.toISOString().split("T")[0];
  }

  private static formatDate(value: unknown): string {
    if (value instanceof Date) {
      return value.toISOString().split("T")[0];
    }

    const stringValue = String(value || "");

    if (/^\d{4}-\d{2}-\d{2}$/.test(stringValue)) {
      return stringValue;
    }

    const date = new Date(stringValue);

    if (Number.isNaN(date.getTime())) {
      throw new Error("Invalid Item Journal posting date.");
    }

    return date.toISOString().split("T")[0];
  }

  private static async insertGlLedgerEntry(
    client: PoolClient,
    params: {
      companyId: string;
      accountId: string;

      sourceJournalId: string;

      entryNo: string;
      postingDate: string;

      sourceType: GLJournalSource;

      reference?: string | null;
      description?: string | null;

      debit: number;
      credit: number;

      currencyId?: string | null;
      exchangeRate?: number | null;

      debitFcy?: number;
      creditFcy?: number;

      sourceDocumentId?: string | null;
      sourceDocumentNo?: string | null;

      partyType?: string | null;
      partyId?: string | null;

      documentNo?: string | null;
      postedBy?: string | null;
    },
  ): Promise<void> {
    // A zero leg (e.g. no variance) is not written
    if (!Number(params.debit || 0) && !Number(params.credit || 0)) return;
    await client.query(
      `
      INSERT INTO gl_ledger_entries (
        company_id,
        account_id,

        source_journal_id,
        entry_no,
        posting_date,
        source_type,

        reference,
        description,

        debit,
        credit,

        currency_id,
        exchange_rate,
        debit_fcy,
        credit_fcy,

        source_document_id,
        source_document_no,

        party_type,
        party_id,

        document_no,
        posted_by,
        posted_at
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

        $17,
        $18,

        $19,
        $20,
        NOW()
      )
    `,
      [
        params.companyId,
        params.accountId,

        params.sourceJournalId,
        params.entryNo,
        params.postingDate,
        params.sourceType,

        params.reference ?? null,
        params.description ?? null,

        Number(params.debit || 0),
        Number(params.credit || 0),

        params.currencyId ?? null,
        Number(params.exchangeRate ?? 1),

        Number(params.debitFcy || 0),
        Number(params.creditFcy || 0),

        params.sourceDocumentId ?? null,
        params.sourceDocumentNo ?? null,

        params.partyType ?? null,
        params.partyId ?? null,

        params.documentNo ?? null,
        params.postedBy ?? null,
      ],
    );
  }

  private static async createGlLedgerEntries(
    client: PoolClient,
    companyId: string,
    journalId: string,
    entryNo: string,
    reference: string | null,
    currencyId: string | null,
    exchangeRate: number,
    postingDate: string,
    postingLines: ItemJournalLineInput[],
    userId?: string,
    actualCostByLine: Map<string, number> = new Map(),
  ) {
    const accountsByItem = new Map<string, Awaited<ReturnType<typeof AccountResolutionService.resolvePurchaseAccounts>>>();
    for (const line of postingLines) {
      const amount = Number(line.amount || 0);

      if (!line.item_id) {
        throw new Error(
          `Item journal line ${line.journal_line_id} is missing an item.`,
        );
      }

      if (!line.balancing_account_id) {
        throw new Error(
          `Item journal line ${line.journal_line_id} is missing a balancing account.`,
        );
      }

      /**
       * Resolve the inventory account for this item.
       *
       * This uses the same account-resolution mechanism already
       * used by Purchase Receipt.
       */
      // Accounts once per item (they used to be resolved again for every line)
      let accounts = accountsByItem.get(String(line.item_id));
      if (!accounts) {
        accounts = await AccountResolutionService.resolvePurchaseAccounts(client, companyId, line.item_id);
        accountsByItem.set(String(line.item_id), accounts);
      }

      const inventoryAccountId = accounts.inventory_account_id;

      if (!inventoryAccountId) {
        throw new Error(
          `Inventory account is not configured for item ${line.item_id}.`,
        );
      }

      const quantity = Number(line.quantity || 0);
      const unitCost = Number(line.cost_per_unit || 0);

      const calculatedAmount = Number((quantity * unitCost).toFixed(2));

      // A negative entry has no price of its own (it goes out at the engine's cost), so only
      // a positive entry's amount is checked against quantity × cost
      if (line.transaction_type === "Positive Entry" && Math.abs(calculatedAmount - amount) > 0.01) {
        throw new Error(
          `Item journal line ${line.journal_line_id} has an amount of ${amount}, ` +
            `but quantity ${quantity} × unit cost ${unitCost} = ${calculatedAmount}.`,
        );
      }

      const isPositive = line.transaction_type === "Positive Entry";

      const toFcy = (value: number) =>
        exchangeRate === 0 ? value : Number((value / exchangeRate).toFixed(2));

      // Inventory moves at the engine's value. A negative entry has no price of its own:
      // both sides use that value. A positive entry credits the balancing account with
      // the typed amount; any difference to the inventory value (standard costing) goes
      // to the purchase price variance account.
      const inventoryValue = actualCostByLine.has(String(line.journal_line_id))
        ? Number(actualCostByLine.get(String(line.journal_line_id)))
        : amount;
      const balancingValue = isPositive ? amount : inventoryValue;
      const varianceValue = isPositive ? Number((amount - inventoryValue).toFixed(2)) : 0;

      const amountFcy = toFcy(balancingValue);
      const inventoryFcy = toFcy(inventoryValue);

      // Nothing to post for a line valued at zero (e.g. stock found at no cost)
      if (Math.abs(inventoryValue) < 0.005 && Math.abs(balancingValue) < 0.005) continue;

      if (Math.abs(varianceValue) >= 0.01) {
        const varianceAccountId = accounts.purchase_price_variance_account_id;
        if (!varianceAccountId) {
          throw new Error(
            `Item journal line ${line.journal_line_id}: the item is valued at ${inventoryValue} but the line amount is ${amount}. ` +
              "Set up a purchase price variance account for the item to post the difference.",
          );
        }
        await this.insertGlLedgerEntry(client, {
          companyId,
          accountId: varianceAccountId,
          sourceJournalId: journalId,
          entryNo,
          postingDate,
          sourceType: "INVENTORY",
          reference: reference || entryNo,
          description: `Cost variance - positive inventory adjustment for item ${line.item_id}`,
          debit: varianceValue > 0 ? varianceValue : 0,
          credit: varianceValue < 0 ? -varianceValue : 0,
          currencyId: currencyId,
          exchangeRate,
          debitFcy: varianceValue > 0 ? toFcy(varianceValue) : 0,
          creditFcy: varianceValue < 0 ? toFcy(-varianceValue) : 0,
          sourceDocumentId: journalId,
          sourceDocumentNo: entryNo,
          documentNo: entryNo,
          postedBy: userId || null,
        });
      }

      /**
       * Positive Entry:
       *
       * DR Inventory
       * CR Balancing Account
       */
      if (isPositive) {
        await this.insertGlLedgerEntry(client, {
          companyId,
          accountId: inventoryAccountId,

          sourceJournalId: journalId,

          entryNo,
          postingDate,

          sourceType: "INVENTORY",

          reference: reference || entryNo,

          description: `Inventory adjustment - positive entry for item ${line.item_id}`,

          debit: inventoryValue,
          credit: 0,

          currencyId: currencyId,
          exchangeRate,

          debitFcy: inventoryFcy,
          creditFcy: 0,

          sourceDocumentId: journalId,
          sourceDocumentNo: entryNo,

          documentNo: entryNo,

          postedBy: userId || null,
        });

        await this.insertGlLedgerEntry(client, {
          companyId,
          accountId: line.balancing_account_id,

          sourceJournalId: journalId,

          entryNo,
          postingDate,

          sourceType: "INVENTORY",

          reference: reference || entryNo,

          description: `Balancing entry - positive inventory adjustment for item ${line.item_id}`,

          debit: 0,
          credit: balancingValue,

          currencyId: currencyId,
          exchangeRate,

          debitFcy: 0,
          creditFcy: amountFcy,

          sourceDocumentId: journalId,
          sourceDocumentNo: entryNo,

          documentNo: entryNo,

          postedBy: userId || null,
        });
      } else {
        /**
         * Negative Entry:
         *
         * DR Balancing Account
         * CR Inventory
         */
        await this.insertGlLedgerEntry(client, {
          companyId,
          accountId: line.balancing_account_id,

          sourceJournalId: journalId,

          entryNo,
          postingDate,

          sourceType: "INVENTORY",

          reference: reference || entryNo,

          description: `Balancing entry - negative inventory adjustment for item ${line.item_id}`,

          debit: balancingValue,
          credit: 0,

          currencyId: currencyId,
          exchangeRate,

          debitFcy: amountFcy,
          creditFcy: 0,

          sourceDocumentId: journalId,
          sourceDocumentNo: entryNo,

          documentNo: entryNo,

          postedBy: userId || null,
        });

        await this.insertGlLedgerEntry(client, {
          companyId,
          accountId: inventoryAccountId,

          sourceJournalId: journalId,

          entryNo,
          postingDate,

          sourceType: "INVENTORY",

          reference: reference || entryNo,

          description: `Inventory adjustment - negative entry for item ${line.item_id}`,

          debit: 0,
          credit: inventoryValue,

          currencyId: currencyId,
          exchangeRate,

          debitFcy: 0,
          creditFcy: inventoryFcy,

          sourceDocumentId: journalId,
          sourceDocumentNo: entryNo,

          documentNo: entryNo,

          postedBy: userId || null,
        });
      }
    }
  }
}
