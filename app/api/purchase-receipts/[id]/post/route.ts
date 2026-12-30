// app/api/purchase-receipts/[id]/post/route.ts

import { NextRequest, NextResponse } from "next/server";
import { authorize } from "@/lib/auth/authorize";
import { PurchaseReceiptPostingService } from "@/lib/services/purchase-receipts/purchase-receipt-posting.service";

interface RouteParams {
  params: Promise<{
    id: string;
  }>;
}

export async function POST(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id: receiptId } = await params;

    // Company and user always from the session, never from request headers
    const auth = await authorize("signed-in");
    if (!auth.ok) return auth.response;
    const { companyId, userId } = auth.ctx;

    if (!receiptId) {
      return NextResponse.json(
        {
          error:
            "Bad Request: Target purchase receipt identifier missing from path route execution.",
        },
        { status: 400 },
      );
    }

    // 2. Invoke the posting orchestration engine
    // This executes validations, moves inventory, posts to G/L, and updates PO status atomically.
    await PurchaseReceiptPostingService.post(companyId, receiptId, userId);

    return NextResponse.json(
      {
        success: true,
        message: `Purchase receipt document ${receiptId} posted successfully. General Ledger and stock profiles finalized.`,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error(
      `[PURCHASE_RECEIPT_POST_FAILURE] Errors occurred processing receipt posting execution:`,
      error,
    );

    // Handle specific relational control constraints gracefully
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Internal database operation failure.";

    return NextResponse.json(
      {
        success: false,
        error: errorMessage,
      },
      { status: 500 },
    );
  }
}
