// app/api/debit-notes/[id]/dispatch/route.ts

import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { StockDeAllocationService } from "@/lib/services/debit-notes/stock-deallocation.service";
import { DebitNoteService } from "@/lib/services/debit-notes/debit-note.service";
import { StockDeAllocationPayload } from "@/types/debit-note";

type RouteContext = {
  params: Promise<{ id: string }>;
};

interface IncomingDispatch {
  supplier_id: string;
  warehouse_id?: string;
  dispatch_date?: string;
  posting_date?: string;
  reference?: string;
  notes?: string;
  currency_id?: string;
  exchange_rate?: number;
  financials?: {
    amount: number;
    discount?: number;
    vat: number;
    amountInclVat: number;
  };
}

interface RequestBody {
  dispatch: IncomingDispatch;
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const client = await pool.connect();
  try {
    const companyId = await getCompanyId();
    const userId = req.headers.get("x-user-id") || undefined;
    const { id } = await params;

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const body: RequestBody = await req.json();
    const { dispatch } = body;

    await client.query("BEGIN");

    // 1. Fetch persistent Debit Note Lines directly from DB with row locks
    const dnLinesResult = await client.query(
      `
      SELECT 
        id,
        line_no,
        line_type,
        item_id,
        warehouse_id,
        quantity,
        returned_quantity,
        unit_cost,
        discount_amount
      FROM debit_note_lines
      WHERE debit_note_id = $1
        AND company_id = $2
        AND COALESCE(is_deleted, false) = false
        AND (line_type = 'ITEM' OR (line_type IS NULL AND item_id IS NOT NULL))
      FOR UPDATE
      `,
      [id, companyId],
    );

    const dbLines = dnLinesResult.rows;

    // 2. Filter for lines that still have remaining quantities to dispatch/return
    const unfulfilledLines = dbLines.filter((l) => {
      const qty = Number(l.quantity || 0);
      const ret = Number(l.returned_quantity || 0);
      return qty - ret > 0;
    });

    if (!unfulfilledLines.length) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          success: false,
          error:
            "No open line quantities available to dispatch on this debit note.",
        },
        { status: 400 },
      );
    }

    // 3. Map database lines to StockDeAllocationPayload format
    const payload: StockDeAllocationPayload = {
      dispatch: {
        debit_note_id: id,
        vendor_id: dispatch.supplier_id,
        warehouse_id:
          dispatch.warehouse_id || unfulfilledLines[0]?.warehouse_id,
        dispatch_date:
          dispatch.dispatch_date || new Date().toISOString().split("T")[0],
        posting_date:
          dispatch.posting_date || new Date().toISOString().split("T")[0],
        reference_no: dispatch.reference,
        notes: dispatch.notes,
        currency_id: dispatch.currency_id,
        exchange_rate: dispatch.exchange_rate,
        userId,
      },
      // One dispatch line per batch chosen in the de-allocation modal (location, batch,
      // bin, serial, use-by), so the stock outbound takes exactly that stock
      lines: await DebitNoteService.buildDispatchLines(client, companyId, unfulfilledLines, dispatch.warehouse_id),
    };

    // 4. Execute Transactional Dispatch (Stock Return & GL Ledger Entries)
    const dispatchResult = await StockDeAllocationService.createTransactional(
      client,
      companyId,
      payload,
    );

    // 5. Recalculate Debit Note status dynamically
    await DebitNoteService.recalculateStatus(client, id);

    await client.query("COMMIT");
    return NextResponse.json({ success: true, dispatchId: dispatchResult.id });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Stock dispatch error:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to dispatch stock",
      },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}
