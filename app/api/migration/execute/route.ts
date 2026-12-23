// app/api/migration/execute/route.ts
//
// POST { module, purchase_order_id, rows, skip_invalid? } → { total, success, failed, rows }
// Lines are added in one transaction. Without skip_invalid nothing is imported while any row
// has an error.

import { NextRequest, NextResponse } from "next/server";

import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { executeMigration } from "@/lib/migration/migration.service";
import { MigrationError, type MigrationModule } from "@/lib/migration/migration.types";

export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const session = await getServerSession(authOptions);

    const body = await req.json();
    if (!body?.purchase_order_id) throw new MigrationError("Save the purchase order before importing lines.", 400);
    if (!Array.isArray(body.rows) || !body.rows.length) throw new MigrationError("No rows to import.", 400);

    const result = await executeMigration((body.module as MigrationModule) || "PURCHASE_ORDER_LINES", body.rows, {
      company_id: companyId,
      user_id: session?.user?.id ? String(session.user.id) : undefined,
      purchase_order_id: String(body.purchase_order_id),
      skip_invalid: body.skip_invalid === true,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof MigrationError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("Migration execute error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "The import failed." }, { status: 500 });
  }
}
