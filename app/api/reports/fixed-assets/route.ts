// app/api/reports/fixed-assets/route.ts
//
// Fixed Asset reports. Needs "Fixed Asset Reports → View" (company admins always pass).
//   GET  → the company's categories and locations for the filters
//   POST { type, from, to, categoryId?, locationId?, status?, includeDisposed? } → { type, from, to, currencyCode, rows }

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { pool } from "@/lib/db";
import { FixedAssetError } from "@/lib/services/fixed-assets/fa-common";
import { FA_REPORT_PERMISSION, FaReportService, ensureFaReportPermission, parseReportFilters } from "@/lib/services/fixed-assets/fa-report.service";
import { ensureFixedAssetSchema } from "@/lib/services/fixed-assets/fa-schema";

export const dynamic = "force-dynamic";

// Listed on Setup › Roles as soon as the server starts using it
void ensureFaReportPermission();

export const GET = withPermission(FA_REPORT_PERMISSION, async (_req, _context: unknown, auth) => {
  try {
    await ensureFixedAssetSchema();
    const [categories, locations] = await Promise.all([
      pool.query(`SELECT id, name FROM fa_categories WHERE company_id = $1 ORDER BY lower(name)`, [auth.companyId]),
      pool.query(`SELECT id, name FROM fa_setup_lists WHERE company_id = $1 AND list_type = 'locations' ORDER BY lower(name)`, [auth.companyId]),
    ]);
    return NextResponse.json({ categories: categories.rows, locations: locations.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Fixed asset report lookups error:", error);
    return NextResponse.json({ error: "Could not load the filters." }, { status: 500 });
  }
});

export const POST = withPermission(FA_REPORT_PERMISSION, async (req, _context: unknown, auth) => {
  try {
    const filters = parseReportFilters(await req.json().catch(() => null));
    const result = await FaReportService.run(auth.companyId, filters);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof FixedAssetError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Fixed asset report error:", error);
    return NextResponse.json({ error: "Failed to generate the report." }, { status: 500 });
  }
});
