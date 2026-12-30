// app/api/setup/posting/purchase-groups/[id]/route.ts
// Setup › Posting: change or delete a purchase posting group. Company admins only, own company only.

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
      `UPDATE purchase_posting_groups SET
        posting_group_id = $1,
        payable_account_id = $2,
        purchase_account_id = $3,
        discount_account_id = $4,
        vat_account_id = $5,
        inventory_account_id = $6,
        grni_account_id = $7
       WHERE id::text = $8 AND company_id = $9`,
      [
        b.posting_group_id,
        b.payable_account_id,
        b.purchase_account_id,
        b.discount_account_id || null,
        b.vat_account_id || null,
        b.inventory_account_id || null,
        b.grni_account_id || null,
        id,
        auth.ctx.companyId,
      ],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Posting group not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Purchase Groups PUT Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, context: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  try {
    const { id } = await context.params;
    const result = await pool.query(`DELETE FROM purchase_posting_groups WHERE id::text = $1 AND company_id = $2`, [id, auth.ctx.companyId]);
    if (!result.rowCount) return NextResponse.json({ error: "Posting group not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if ((error as { code?: string }).code === "23503") {
      return NextResponse.json({ error: "The posting group is still in use." }, { status: 409 });
    }
    console.error("Purchase Groups DELETE Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
