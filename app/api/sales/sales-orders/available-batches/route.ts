// app/api/sales/sales-orders/available-batches/route.ts
//
// Available stock of an item for an allocation modal (sales order, negative item journal):
// the open stock layers of the stock ledger, with what other documents and unposted
// transfers hold taken off. Stock from every source (purchase receipts, opening balances,
// positive journals, customer returns, transfers in) can be allocated.
//
// GET ?item_id=&warehouse_id=&location_id=
//      &sales_order_id=   (the order being edited: its own holds don't count)
//      &journal_id=       (the item journal being edited)
//      &debit_note_id=    (the debit note being edited)

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import {
  StockReservationService,
  type ReservationDocumentType,
} from "@/lib/services/inventory/stock-reservation.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const params = new URL(req.url).searchParams;
    const itemId = params.get("item_id");
    const warehouseId = params.get("warehouse_id") || null;
    const locationId = params.get("location_id") || null;

    if (!itemId || !UUID.test(itemId)) {
      return NextResponse.json({ success: false, error: "item_id parameter is required." }, { status: 400 });
    }
    for (const [name, value] of [
      ["warehouse_id", warehouseId],
      ["location_id", locationId],
    ] as const) {
      if (value && !UUID.test(value)) {
        return NextResponse.json({ success: false, error: `${name} is not valid.` }, { status: 400 });
      }
    }

    let excludeDocument: { type: ReservationDocumentType; id: string } | null = null;
    const exclusions: [string, ReservationDocumentType][] = [
      ["sales_order_id", "SALES_ORDER"],
      ["journal_id", "ITEM_JOURNAL"],
      ["debit_note_id", "DEBIT_NOTE"],
    ];
    for (const [param, type] of exclusions) {
      const value = params.get(param);
      if (value && UUID.test(value)) {
        excludeDocument = { type, id: value };
        break;
      }
    }

    const layers = await StockReservationService.availableLayers(pool, companyId, {
      itemId,
      warehouseId,
      locationId,
      excludeDocument,
    });

    // Same shape as before, so the modals keep working: the stock layer is the source
    const data = layers.map((l) => ({
      id: l.layer_id,
      source_allocation_id: l.layer_id,
      inbound_entry_id: l.layer_id,

      item_id: l.item_id,
      warehouse_id: l.warehouse_id,
      location_id: l.location_id || "",
      location_name: l.location_name || "",

      batch_no: l.batch_no || "",
      serial_no: l.serial_no || "",
      // Bin and serial number are one value
      bin_code: l.serial_no || "",

      expiry_date: l.expiry_date || "",
      date_received: l.date_received || "",
      prod_date: l.prod_date || "",

      allocated_quantity: l.on_hand,
      reserved_quantity: l.held_by_others,
      returned_quantity: 0,
      available_quantity: l.available,

      unit_cost: l.unit_cost,
      received_at: l.posting_date,
      transaction_type: l.transaction_type,
    }));

    return NextResponse.json({ success: true, count: data.length, data });
  } catch (err) {
    console.error("[GET_AVAILABLE_BATCHES_ERROR]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to fetch available inventory batches.",
      },
      { status: 500 },
    );
  }
}
