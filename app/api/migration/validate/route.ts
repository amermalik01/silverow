// app/api/migration/validate/route.ts
//
// POST { module, purchase_order_id, rows } → { rows: [{ row, success, errors, data }] }
// `data` is the resolved line (names, cost, VAT and amounts) shown in the import preview.

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { validateMigration } from "@/lib/migration/migration.service";
import { MigrationError, type MigrationModule } from "@/lib/migration/migration.types";

export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    if (!Array.isArray(body?.rows)) throw new MigrationError("No rows to check.", 400);

    const result = await validateMigration((body.module as MigrationModule) || "PURCHASE_ORDER_LINES", body.rows, {
      company_id: companyId,
      purchase_order_id: String(body.purchase_order_id ?? ""),
    });
    return NextResponse.json({ rows: result });
  } catch (err) {
    if (err instanceof MigrationError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("Migration validate error:", err);
    return NextResponse.json({ error: "The rows could not be checked." }, { status: 500 });
  }
}
