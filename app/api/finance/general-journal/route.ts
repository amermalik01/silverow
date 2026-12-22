// app/api/finance/general-journal/route.ts

import { NextRequest, NextResponse } from "next/server";
import { withFinancePermission } from "@/lib/services/finance/finance-access";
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

async function handleGET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 20);

    let status: "posted" | "unposted" | undefined = undefined;
    if (statusParam === "posted") status = "posted";
    if (statusParam === "unposted") status = "unposted";

    // Returns { rows, pagination }
    const result = await JournalService.list(companyId, {
      status,
      source: "GENERAL",
      page,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load records" }, { status: 500 });
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
    console.error(err);
    return NextResponse.json({ error: dbError.message || "Failed" }, { status: 500 });
  }
}



/* export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") as "posted" | "unposted" | null;

    // database text field query value can stay whatever your DB records expect
    const data = await JournalService.list(companyId, {
      status: status || undefined,
      source: "GENERAL",
    });

    return NextResponse.json({ data });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Failed to load journals" },
      { status: 500 },
    );
  }
} */

/* export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const amountNum = parseFloat(body.amount);

    if (isNaN(amountNum) || amountNum <= 0) {
      return NextResponse.json(
        { error: "Amount must be greater than 0" },
        { status: 400 },
      );
    }

    const lines = [];

    if (body.type === "PAYMENT") {
      lines.push({
        account_id: body.account_id,
        debit: amountNum,
        credit: 0,
        description: body.description,
      });

      lines.push({
        account_id: "YOUR_SYSTEM_BANK_OR_CASH_ACCOUNT_ID",
        debit: 0,
        credit: amountNum,
        description: body.description,
      });
    } else {
      lines.push({
        account_id: body.account_id,
        debit: 0,
        credit: amountNum,
        description: body.description,
      });

      lines.push({
        account_id: "YOUR_SYSTEM_BANK_OR_CASH_ACCOUNT_ID",
        debit: amountNum,
        credit: 0,
        description: body.description,
      });
    }

    // ✅ FIXED: Using upper-case "GENERAL" to match JournalSource type definitions
    const balancedPayload = {
      entry_date: body.entry_date,
      source: "GENERAL" as const,
      reference: body.reference,
      description: body.description,
      lines: lines,
    };

    const result = await JournalService.create(companyId, balancedPayload);
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to create journal",
      },
      { status: 500 },
    );
  }
} */

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const GET = withFinancePermission([["gl_journal", "view"]], handleGET);
export const POST = withFinancePermission([["gl_journal", "create"]], handlePOST, { postFlagModule: "gl_journal" });
