// app/api/debit-notes/[id]/lines/route.ts
//
// Lines of a debit note with their return allocations. Same data (and the same code) as the
// debit note screen: DebitNoteService.loadLines.

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { DebitNoteService } from "@/lib/services/debit-notes/debit-note.service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const companyId = await getCompanyId();
    const { id } = await params;

    if (!companyId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    if (!id) {
      return NextResponse.json({ success: false, error: "Debit Note ID is required." }, { status: 400 });
    }

    const [noteResult, lines] = await Promise.all([
      pool.query(`SELECT id FROM debit_notes WHERE id = $1 AND company_id = $2 LIMIT 1`, [id, companyId]),
      DebitNoteService.loadLines(pool, companyId, id),
    ]);

    if (noteResult.rowCount === 0) {
      return NextResponse.json({ success: false, error: "Debit Note not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true, lines });
  } catch (err) {
    console.error("[GET_DEBIT_NOTE_LINES_ERROR]:", err);

    return NextResponse.json({ success: false, error: "Failed to load Debit Note lines." }, { status: 500 });
  }
}
