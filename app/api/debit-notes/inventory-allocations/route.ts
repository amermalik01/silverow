// app/api/debit-notes/inventory-allocations/route.ts

import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { StockDeAllocationValidationService } from "@/lib/services/debit-notes/stock-deallocation-validation.service";
import { StockReservationService } from "@/lib/services/inventory/stock-reservation.service";

/**
 * Stock a debit note line can return to the vendor: the open stock layers of the item
 * (received on the line's purchase order line when it has one), with what other documents
 * hold taken off, plus the layers the line already holds (with their return quantity).
 *
 * GET ?item_id=&warehouse_id=&purchase_order_line_id=&purchase_invoice_line_id=&debit_note_line_id=
 */
export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);

    let itemId = searchParams.get("item_id");
    let warehouseId = searchParams.get("warehouse_id");
    const debitNoteLineId = searchParams.get("debit_note_line_id");
    let purchaseInvoiceLineId = searchParams.get("purchase_invoice_line_id");
    let purchaseOrderLineId = searchParams.get("purchase_order_line_id");

    if (!itemId && !debitNoteLineId) {
      return NextResponse.json(
        { success: false, error: "item_id or debit_note_line_id is required." },
        { status: 400 },
      );
    }

    // The line being edited: its note's holds don't count against it
    let debitNoteId: string | null = null;
    if (debitNoteLineId) {
      const lineRes = await pool.query(
        `SELECT dnl.debit_note_id::text AS debit_note_id, dnl.item_id::text AS item_id,
                dnl.warehouse_id::text AS warehouse_id,
                dnl.purchase_order_line_id::text AS purchase_order_line_id,
                dnl.purchase_invoice_line_id::text AS purchase_invoice_line_id
           FROM debit_note_lines dnl
          WHERE dnl.id = $1 AND dnl.company_id = $2`,
        [debitNoteLineId, companyId],
      );
      const line = lineRes.rows[0];
      if (line) {
        debitNoteId = line.debit_note_id;
        itemId ||= line.item_id;
        warehouseId ||= line.warehouse_id;
        purchaseOrderLineId ||= line.purchase_order_line_id;
        purchaseInvoiceLineId ||= line.purchase_invoice_line_id;
      }
    }
    if (!itemId) {
      return NextResponse.json({ success: true, data: [] });
    }

    // Return what was bought: layers received on the purchase order line (an invoice line
    // leads to its order line through the purchase stock rows)
    let purchaseOrderLineIds: string[] | null = null;
    if (purchaseOrderLineId) {
      purchaseOrderLineIds = [purchaseOrderLineId];
    } else if (purchaseInvoiceLineId) {
      const poRes = await pool.query<{ id: string }>(
        `SELECT DISTINCT purchase_order_line_id::text AS id
           FROM inventory_allocations
          WHERE company_id = $1 AND purchase_invoice_line_id = $2 AND purchase_order_line_id IS NOT NULL`,
        [companyId, purchaseInvoiceLineId],
      );
      purchaseOrderLineIds = poRes.rows.map((r) => r.id);
      if (!purchaseOrderLineIds.length) purchaseOrderLineIds = null;
    }

    const layers = await StockReservationService.availableLayers(pool, companyId, {
      itemId,
      warehouseId,
      purchaseOrderLineIds,
      excludeDocument: debitNoteId ? { type: "DEBIT_NOTE", id: debitNoteId } : null,
      includeEmpty: true,
    });

    const holds = debitNoteLineId
      ? await StockReservationService.lineReservations(pool, companyId, "DEBIT_NOTE", [debitNoteLineId])
      : [];
    const heldOnLayer = new Map<string, number>();
    for (const h of holds) heldOnLayer.set(h.layer_id, (heldOnLayer.get(h.layer_id) ?? 0) + h.open_quantity);

    const data = layers
      .filter((l) => l.available > 0.000001 || heldOnLayer.has(l.layer_id))
      .map((l) => {
        const returnQuantity = Number((heldOnLayer.get(l.layer_id) ?? 0).toFixed(6));
        // Most this line can return from the layer (its own hold included)
        const free = l.available;
        return {
          id: l.layer_id,
          source_allocation_id: l.layer_id,
          inbound_entry_id: l.layer_id,
          company_id: companyId,
          debit_note_line_id: debitNoteLineId || null,
          item_id: l.item_id,
          warehouse_id: l.warehouse_id,
          location_id: l.location_id || "",
          location_name: l.location_name || "",
          batch_no: l.batch_no || "",
          serial_no: l.serial_no || "",
          bin_code: l.serial_no || "",
          expiry_date: l.expiry_date || "",
          date_received: l.date_received || "",
          prod_date: l.prod_date || "",
          unit_cost: l.unit_cost,
          purchase_order_line_id: purchaseOrderLineId || null,
          purchase_invoice_line_id: purchaseInvoiceLineId || null,

          allocated_quantity: l.received_quantity,
          original_quantity: l.received_quantity,
          returned_quantity: Math.max(0, Number((l.received_quantity - free).toFixed(6))),
          already_returned_before_this_dn: Math.max(0, Number((l.received_quantity - free).toFixed(6))),
          available_before_this_dn: Math.max(0, Number((free - returnQuantity).toFixed(6))),
          available_quantity_for_edit: free,
          available_quantity: free,
          return_quantity: returnQuantity,
        };
      });

    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error("[GET_INVENTORY_ALLOCATIONS_ERROR]:", err);
    return NextResponse.json(
      { success: false, error: "Failed to fetch available inventory allocations." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const client = await pool.connect();

  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized",
        },
        { status: 401 },
      );
    }

    const body = await req.json();

    const { debit_note_line_id, required_quantity, allocations } = body;

    if (
      required_quantity === undefined ||
      required_quantity === null ||
      required_quantity === ""
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "required_quantity is required.",
        },
        { status: 400 },
      );
    }

    const requiredQuantity = Number(required_quantity);

    if (!Number.isFinite(requiredQuantity) || requiredQuantity <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "required_quantity must be greater than zero.",
        },
        { status: 400 },
      );
    }

    if (!Array.isArray(allocations)) {
      return NextResponse.json(
        {
          success: false,
          error: "allocations must be an array.",
        },
        { status: 400 },
      );
    }

    if (allocations.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "At least one allocation is required.",
        },
        { status: 400 },
      );
    }

    if (debit_note_line_id) {
      const lineResult = await client.query(
        `
        SELECT
          dnl.id,
          dnl.item_id,
          dnl.warehouse_id,
          dnl.quantity,

          dn.id AS debit_note_id,
          dn.company_id

        FROM debit_note_lines dnl

        INNER JOIN debit_notes dn
          ON dn.id = dnl.debit_note_id

        WHERE dnl.id = $1
          AND dnl.company_id = $2
          AND dnl.is_deleted = false
          AND dn.company_id = $2
        `,
        [debit_note_line_id, companyId],
      );

      if (lineResult.rowCount === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Debit Note line not found.",
          },
          { status: 404 },
        );
      }

      const line = lineResult.rows[0];

      const lineQuantity = Number(line.quantity) || 0;

      if (requiredQuantity > lineQuantity) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Required return quantity cannot exceed the Debit Note line quantity.",
          },
          { status: 400 },
        );
      }
    }

    await client.query("BEGIN");

    const result = await StockDeAllocationValidationService.validate(
      client,
      companyId,
      {
        debit_note_line_id: debit_note_line_id || null,

        required_quantity: requiredQuantity,

        allocations,
      },
    );

    await client.query("COMMIT");

    return NextResponse.json({
      success: true,
      message: "Stock deallocation validation successful.",
      data: result,
    });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors.
    }

    const message =
      err instanceof Error
        ? err.message
        : "Stock deallocation validation failed.";

    console.error("[POST_DEBIT_NOTE_ALLOCATION_VALIDATION]:", err);

    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 400 },
    );
  } finally {
    client.release();
  }
}
