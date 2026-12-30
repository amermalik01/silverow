// app/api/setup/posting/inventory-groups/[id]/route.ts
// Setup › Posting: change or delete an inventory posting group. Company admins only, own company only.

import { NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";

type Context = { params: Promise<{ id: string }> };

export async function PUT(req: Request, context: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  try {
    const { id } = await context.params;
    const b = await req.json();

    const result = await pool.query(
      `UPDATE inventory_posting_groups SET
        posting_group_id = $1, inventory_account_id = $2, cogs_account_id = $3, adjustment_account_id = $4
       WHERE id::text = $5 AND company_id = $6`,
      [b.posting_group_id, b.inventory_account_id, b.cogs_account_id, b.adjustment_account_id, id, auth.ctx.companyId],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Posting group not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Inventory Groups PUT Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, context: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  try {
    const { id } = await context.params;
    const result = await pool.query(`DELETE FROM inventory_posting_groups WHERE id::text = $1 AND company_id = $2`, [id, auth.ctx.companyId]);
    if (!result.rowCount) return NextResponse.json({ error: "Posting group not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if ((error as { code?: string }).code === "23503") {
      return NextResponse.json({ error: "The posting group is still in use." }, { status: 409 });
    }
    console.error("Inventory Groups DELETE Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
