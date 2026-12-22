// app/api/finance/general-journal/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { deleteDraftJournal, financeAccess, withFinancePermission } from "@/lib/services/finance/finance-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { JournalService } from "@/lib/services/journal.service";

interface IncomingJournalLine {
  transaction_type: "gl_no" | "customer" | "supplier";
  account_id: string;
  party_id: string;
  currency_id: string;
  exchange_rate: number | string;
  debit: number | string;
  credit: number | string;
  description?: string;
  balancing_account_id: string;
}

/**
 * General journal lines are plain G/L lines dated on the journal date:
 * no customer/supplier party, no inline balancing account (each side is its own line).
 */
function toGeneralLines(body: { entry_date?: string; lines?: IncomingJournalLine[] }) {
  return (body.lines || []).map((line: IncomingJournalLine) => ({
    ...line,
    transaction_type: "gl_no" as const,
    party_id: undefined,
    party_type: undefined,
    balancing_account_id: undefined,
    posting_date: body.entry_date,
    debit: Number(Number(line.debit || 0).toFixed(2)),
    credit: Number(Number(line.credit || 0).toFixed(2)),
    exchange_rate: Number(Number(line.exchange_rate || 1.0).toFixed(6)),
  }));
}

function checkGeneralJournal(body: { entry_date?: string; description?: string; reference?: string; lines?: IncomingJournalLine[] }) {
  if (!body.entry_date || !/^\d{4}-\d{2}-\d{2}$/.test(body.entry_date)) return "Please choose the journal date.";
  // The form has no header description: use the first line's description, the reference, or a plain label.
  if (!body.description || !String(body.description).trim()) {
    const firstLine = (body.lines || []).map((l) => String((l as { description?: string }).description ?? "").trim()).find(Boolean);
    body.description = firstLine || String(body.reference ?? "").trim() || "General Journal";
  }
  const lines = body.lines || [];
  if (lines.length < 2) return "A journal needs at least two lines.";
  if (lines.some((l) => !l.account_id)) return "Choose an account on every line.";
  return null;
}

async function handleGET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const companyId = await getCompanyId();
    if (!companyId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const data = await JournalService.get(companyId, id);

    if (!data)
      return NextResponse.json({ error: "Journal not found" }, { status: 404 });

    return NextResponse.json(data);
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Failed to load journal" },
      { status: 500 },
    );
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const body = await req.json();

    const problem = checkGeneralJournal(body);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    const normalizedLines = toGeneralLines(body);

    const balancedPayload = {
      entry_date: body.entry_date,
      source: "GENERAL" as const,
      reference: body.reference,
      description: body.description,
      notes: typeof body.notes === "string" ? body.notes : undefined,
      is_posted: !!body.is_posted,
      lines: normalizedLines,
    };

    // 1. Save the lines (the journal stays a draft here)
    await JournalService.update(companyId, id, balancedPayload);

    // 2. "Post Journal": post the saved draft to the ledgers
    if (body.is_posted) {
      await JournalService.post(companyId, id);
      return NextResponse.json({ success: true, posted: true });
    }

    return NextResponse.json({ success: true });
  } catch (err) {

    const dbError = err as { code?: string; message?: string };
    console.error(err);
    return NextResponse.json({ error: dbError.message || "Failed" }, { status: 500 });
  }
}

/* export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const companyId = await getCompanyId();
    if (!companyId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const body = await req.json();
    const amountNum = parseFloat(body.amount);

    const lines = [
      {
        account_id: body.account_id,
        debit: body.type === "PAYMENT" ? amountNum : 0,
        credit: body.type === "RECEIPT" ? amountNum : 0,
        description: body.description,
      },
      {
        account_id: "YOUR_SYSTEM_BANK_OR_CASH_ACCOUNT_ID",
        debit: body.type === "RECEIPT" ? 0 : amountNum,
        credit: body.type === "PAYMENT" ? 0 : amountNum,
        description: body.description,
      },
    ];

    // ✅ FIXED: Using upper-case "GENERAL" to match JournalSource type definitions
    const balancedPayload = {
      entry_date: body.entry_date,
      source: "GENERAL" as const,
      reference: body.reference,
      description: body.description,
      lines,
    };

    await JournalService.update(companyId, id, balancedPayload);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to update journal",
      },
      { status: 500 },
    );
  }
} */

/** Deletes a draft (unposted) journal. Posted journals can't be deleted. */
async function handleDELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await financeAccess();
  if (access instanceof NextResponse) return access;
  const { id } = await params;
  return deleteDraftJournal(access.companyId, id, ["GENERAL"]);
}

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const GET = withFinancePermission([["gl_journal", "view"]], handleGET);
export const PUT = withFinancePermission([["gl_journal", "edit"]], handlePUT, { postFlagModule: "gl_journal" });
export const DELETE = withFinancePermission([["gl_journal", "delete"]], handleDELETE);
