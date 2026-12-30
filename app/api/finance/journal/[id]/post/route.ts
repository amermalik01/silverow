// /api/finance/journal/[id]/post/route.ts

import { NextResponse } from "next/server";
import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

async function handlePOST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = await pool.connect();

  const {id} = await params;

  try {
    await client.query("BEGIN");

    const owned = await client.query(
      `SELECT 1 FROM journal_entries WHERE id::text = $1 AND company_id = $2 FOR UPDATE`,
      [id, companyId]
    );
    if (!owned.rows.length) {
      throw new Error("Journal not found");
    }

    const lines = await client.query(
      `SELECT debit, credit FROM journal_entry_lines WHERE journal_id = $1`,
      [id]
    );

    const totalDebit = lines.rows.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = lines.rows.reduce((s, l) => s + Number(l.credit), 0);

    if (totalDebit !== totalCredit) {
      throw new Error("Journal not balanced");
    }

    await client.query(
      `
      UPDATE journal_entries
      SET is_posted = true, posted_at = now()
      WHERE id::text = $1 AND company_id = $2
      `,
      [id, companyId]
    );

    await client.query("COMMIT");

    return NextResponse.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not post the journal" }, { status: 400 });
  } finally {
    client.release();
  }
}

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const POST = withFinancePermission([["gl_journal", "post"]], handlePOST);
