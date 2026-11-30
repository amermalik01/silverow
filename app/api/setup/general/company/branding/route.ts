// app/api/setup/general/company/branding/route.ts

import { NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

/** GET /api/setup/general/company/branding — name + logo for the app header */
export async function GET() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await pool.query<{ name: string; logo_url: string | null }>(
      `SELECT name, logo_url FROM companies WHERE id = $1`,
      [companyId],
    );

    const row = result.rows[0];
    return NextResponse.json(
      { name: row?.name ?? "", logo_url: row?.logo_url ?? null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Company branding GET error:", error);
    return NextResponse.json(
      { error: "Failed to load company branding." },
      { status: 500 },
    );
  }
}
