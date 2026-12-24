// lib/services/sales/sales-return-receipt.service.ts

import { pool } from "@/lib/db";
import { PoolClient } from "pg";
import { SalesReturnReceiptPayload } from "@/types/sales-return-receipt";
import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { AccountResolutionService } from "@/lib/services/gl/account-resolution.service";
import { GLValidationService } from "@/lib/services/gl/gl-validation.service";
import { JournalLineInput } from "@/types/journal";
import { UnifiedInventoryEngineService } from "@/lib/services/inventory/unified-inventory-engine.service";
import { nextStockDocumentNo } from "@/lib/services/inventory/stock-document-number";

export class SalesReturnReceiptService {
  /**
   * Standalone sales return receipt entry point
   */
  static async create(companyId: string, payload: SalesReturnReceiptPayload) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const receipt = await this.createTransactional(client, companyId, payload);
      await client.query("COMMIT");
      return receipt;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Transactional creation engine reusing unified stock_dispatches & stock_dispatch_lines tables
   */
  static async createTransactional(
    client: PoolClient,
    companyId: string,
    payload: SalesReturnReceiptPayload
  ) {
    // 1. Generate Return Receipt Sequence Number (e.g. SRR-000001)
    // The company's own return receipt series. (The reference used to be taken as the
    // number when one was given, so two receipts could get the same number.)
    const receiptNo = await nextStockDocumentNo(client, companyId, "RETURN_RECEIPT");

    // 2. Insert into unified stock_dispatches table (acting as Return Receipt document)
    const receiptResult = await client.query(
      `
      INSERT INTO stock_dispatches (
        company_id,
        dispatch_no,
        credit_note_id,
        customer_id,
        warehouse_id,
        dispatch_date,
        posting_date,
        reference_no,
        notes,
        status,
        is_posted,
        created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN', false, $10)
      RETURNING *
      `,
      [
        companyId,
        receiptNo,
        payload.receipt.credit_note_id || null,
        payload.receipt.customer_id || null,
        null, // payload.receipt.warehouse_id || 
        payload.receipt.receipt_date,
        payload.receipt.posting_date,
        payload.receipt.reference_no || null,
        payload.receipt.notes || null,
        payload.receipt.userId || null,
      ]
    );

    const receipt = receiptResult.rows[0];
    const currencyId = payload.receipt.currency_id;
    const exchangeRate = payload.receipt.exchange_rate;
    const userId = payload.receipt.userId;

    const glLines: JournalLineInput[] = [];

    // Fetch Inventory System mode (PERPETUAL vs PERIODIC)
    const companyRes = await client.query(
      `SELECT inventory_system FROM companies WHERE id = $1`,
      [companyId]
    );
    const inventorySystem = companyRes.rows[0]?.inventory_system || "PERIODIC";

    for (const line of payload.lines) {
      if (line.item_id && !line.warehouse_id) {
        throw new Error(
          `Warehouse identification is required for returning item ${line.item_id}`
        );
      }

      const qtyReturned = Number(line.quantity);
      if (qtyReturned <= 0) {
        throw new Error("Return receipt quantity must be greater than zero");
      }

      // 3. Validate line open capacity against parent Credit Note Line
      if (line.credit_note_line_id) {
        const cnLineResult = await client.query(
          `
          SELECT quantity, returned_quantity, cancelled_quantity
          FROM credit_note_lines
          WHERE id = $1 AND company_id = $2 FOR UPDATE
          `,
          [line.credit_note_line_id, companyId]
        );

        if (!cnLineResult.rows.length) {
          throw new Error(
            `Credit Note line ${line.credit_note_line_id} not found`
          );
        }

        const cnLine = cnLineResult.rows[0];
        const remainingAllowed =
          Number(cnLine.quantity) -
          Number(cnLine.returned_quantity || 0) -
          Number(cnLine.cancelled_quantity || 0);

        if (qtyReturned > Number(remainingAllowed.toFixed(6))) {
          throw new Error(
            `Return quantity (${qtyReturned}) exceeds remaining open line quantity (${remainingAllowed})`
          );
        }
      }

      // 4. Resolve the historical Unit Cost from original sales dispatch allocations
      // This looks up the exact FIFO cost at which the item was originally shipped out.
      let resolvedUnitCost = 0;

      // A line built from a return allocation carries the cost of the batch it returns
      // (copied from the shipment row): use that, so a return is valued at its own cost
      const lineSource = (line as { source_allocation_id?: string }).source_allocation_id;
      if (lineSource && Number(line.unit_cost || 0) > 0) {
        resolvedUnitCost = Number(line.unit_cost);
      } else if (line.credit_note_line_id) {
        // Find the original shipment allocation cost using the credit note line / sales order connection
        const originalAllocationRes = await client.query(
          `
          SELECT ia.unit_cost
          FROM inventory_allocations ia
          JOIN stock_dispatch_lines sdl ON sdl.id = ia.outbound_line_id
          JOIN credit_note_lines cnl ON cnl.sales_invoice_line_id = sdl.sales_order_line_id
          WHERE cnl.id = $1
            AND cnl.company_id = $2
            AND ia.company_id = $2
            AND ia.outbound_entry_id IS NOT NULL
          ORDER BY ia.created_at DESC
          LIMIT 1
          `,
          [line.credit_note_line_id, companyId]
        );

        if (originalAllocationRes.rows.length > 0) {
          resolvedUnitCost = Number(originalAllocationRes.rows[0].unit_cost || 0);
        }
      }

      // Fallback to item standard cost or request line cost if no prior shipment allocation is found
      if (resolvedUnitCost <= 0) {
        const itemRes = await client.query(
          `SELECT COALESCE(standard_cost, 0) AS standard_cost FROM items WHERE id = $1 AND company_id = $2`,
          [line.item_id, companyId]
        );
        resolvedUnitCost = Number(itemRes.rows[0]?.standard_cost || line.unit_cost || 0);
      }

      const totalCost = Number((qtyReturned * resolvedUnitCost).toFixed(2));

      // const unitCost = Number(line.unit_cost || 0);
      // const totalCost = Number((qtyReturned * unitCost).toFixed(2));

      // 4. Save into unified stock_dispatch_lines table
      const lineResult = await client.query(
        `
        INSERT INTO stock_dispatch_lines (
          company_id, 
          stock_dispatch_id, 
          credit_note_line_id,
          line_no, 
          item_id, 
          warehouse_id, 
          location_id, 
          bin_code,
          batch_no, 
          serial_no, 
          expiry_date, 
          quantity, 
          unit_cost, 
          total_cost
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *
        `,
        [
          companyId,
          receipt.id,
          line.credit_note_line_id || null,
          line.line_no,
          line.item_id,
          line.warehouse_id,
          line.location_id || null,
          line.bin_code || null,
          line.batch_no || null,
          line.serial_no || null,
          line.expiry_date || null,
          qtyReturned,
          resolvedUnitCost,//unitCost,
          totalCost,
        ]
      );

      const receiptLine = lineResult.rows[0];

      // 5. Post physical inbound stock receipt via Inventory Engine
      let inventoryValueToCapitalize = totalCost;
      let ledgerEntryUnitCost = resolvedUnitCost;// unitCost;

      if (line.item_id && line.warehouse_id) {
        // A customer return comes back at the cost it was shipped at (the engine refuses a
        // plain inbound of this type, which is why credit note receipts always failed)
        const inboundRes =
          await UnifiedInventoryEngineService.processSalesReturnInbound(
            client,
            companyId,
            receipt.posting_date,
            {
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              location_id: line.location_id,
              bin_code: line.bin_code,
              batch_no: line.batch_no,
              serial_no: line.serial_no,
              expiry_date: line.expiry_date,
              quantity: qtyReturned,
              unit_cost: resolvedUnitCost,// unitCost,
              reference_type: "SALES_RETURN",
              reference_id: receipt.id,
              reference_line_id: receiptLine.id,
            }
          );

        inventoryValueToCapitalize = Number(inboundRes.ledgerEntry.total_cost);
        ledgerEntryUnitCost = Number(inboundRes.ledgerEntry.unit_cost);
      }

      // 6. Update Credit Note Line returned quantity metrics
      if (line.credit_note_line_id) {
        await client.query(
          `
          UPDATE credit_note_lines
          SET returned_quantity = COALESCE(returned_quantity, 0) + $1, 
              updated_at = NOW()
          WHERE id = $2 AND company_id = $3
          `,
          [qtyReturned, line.credit_note_line_id, companyId]
        );
      }

      // 7. Build GL Postings for Return Receipt (PERPETUAL Mode)
      if (inventorySystem === "PERPETUAL") {
        const accounts = await AccountResolutionService.resolveSalesAccounts(
          client,
          companyId,
          line.item_id
        );

        // DR - Inventory Asset (Increases Asset)
        glLines.push({
          account_id: accounts.inventory_account_id,
          debit: inventoryValueToCapitalize,
          credit: 0,
          item_id: line.item_id,
          warehouse_id: line.warehouse_id,
          quantity: qtyReturned,
          unit_cost: ledgerEntryUnitCost,
          reference_type: "SALES_RETURN",
          reference_id: receipt.id,
          description: `Stock return asset restoration for item ${line.item_id}`,
        });

        // CR - COGS (Reduces Cost of Goods Sold)
        const cogsAccountId = accounts.cogs_account_id;

        if (!cogsAccountId) {
          throw new Error(
            `COGS GL account configuration missing for item ${line.item_id}`
          );
        }

        glLines.push({
          account_id: cogsAccountId,
          debit: 0,
          credit: inventoryValueToCapitalize,
          item_id: line.item_id,
          warehouse_id: line.warehouse_id,
          quantity: qtyReturned,
          unit_cost: ledgerEntryUnitCost,
          reference_type: "SALES_RETURN",
          reference_id: receipt.id,
          description: `COGS adjustment for returned item ${line.item_id}`,
        });
      }
    }

    // 8. Validate GL Balance & Post Journal Entry
    if (glLines.length > 0) {
      GLValidationService.validateBalanced(glLines);

      await GLPostingService.postJournal(client, {
        company_id: companyId,
        entry_date: receipt.posting_date,
        source: "SALES",
        journal_type: "SALES_RETURN",
        reference: receiptNo,
        source_id: receipt.id,
        description: `Posted sales return receipt document: ${receiptNo}`,
        currency_id: currencyId,
        exchange_rate: exchangeRate,
        created_by: userId || null,
        lines: glLines,
      });
    }

    // 9. Mark status as posted in stock_dispatches
    await client.query(
      `
      UPDATE stock_dispatches
      SET is_posted = true, posted_at = NOW(), status = 'POSTED'
      WHERE id = $1 AND company_id = $2
      `,
      [receipt.id, companyId]
    );

    return receipt;
  }
}
