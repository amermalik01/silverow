// /app/api/finance/supplier-journal/route.ts

import { NextRequest, NextResponse } from "next/server";
import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { JournalService } from "@/lib/services/journal.service";

async function handleGET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 20);

    let status: "posted" | "unposted" | undefined = undefined;
    if (statusParam === "posted") status = "posted";
    if (statusParam === "unposted") status = "unposted";

    // Read paginated values using the discriminator source key "SUPPLIER_JOURNAL"
    // Inside the service layer, this cleanly maps to database enum column 'PAYMENT'
    const result = await JournalService.list(companyId, {
      status,
      source: "SUPPLIER_JOURNAL",
      page,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    const dbError = err as { code?: string; message?: string };
    console.error("Supplier Journal List Error:", err);
    return NextResponse.json(
      { error: dbError.message || "Failed to load supplier journals index" },
      { status: 500 },
    );
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();

    const balancedPayload = {
      entry_date: body.entry_date,
      source: "SUPPLIER_JOURNAL" as const, // Triggers "supplier_journal" sequence rules (Prefix: SJ)
      reference: body.reference || null,
      description: body.description || null,
      notes: typeof body.notes === "string" ? body.notes : undefined,
      payment_method: typeof body.payment_method === "string" ? body.payment_method : undefined,
      lines: body.lines || [], // Handles multiple rows balancing debts/credits dynamically from UI form
    };

    const result = await JournalService.create(companyId, balancedPayload);

    // "Post Journal" on a new journal: save it, then post it to the ledgers.
    if (body.is_posted && result?.id) {
      try {
        await JournalService.post(companyId, result.id);
      } catch (postErr) {
        console.error("Journal saved but posting failed:", postErr);
        return NextResponse.json(
          {
            error: `Saved as draft ${result.entry_no ?? ""} but could not post: ${
              postErr instanceof Error ? postErr.message : "posting failed"
            }`,
            id: result.id,
            saved_as_draft: true,
          },
          { status: 422 },
        );
      }
      return NextResponse.json({ ...result, is_posted: true, posted: true });
    }

    return NextResponse.json(result);
  } catch (err) {
    const dbError = err as { code?: string; message?: string };
    console.error("Supplier Journal Create Error:", err);
    return NextResponse.json(
      { error: dbError.message || "Failed to save supplier journal voucher" },
      { status: 500 },
    );
  }
}

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const GET = withFinancePermission([["supplier_journal", "view"]], handleGET);
export const POST = withFinancePermission([["supplier_journal", "create"]], handlePOST, { postFlagModule: "supplier_journal" });
