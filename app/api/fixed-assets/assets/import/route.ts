// app/api/fixed-assets/assets/import/route.ts
//
// Asset Register › Import.
//   GET  – the company's categories, sub-categories, locations and departments for the template's dropdowns.
//   POST – { target: "fixed_assets", rows } imports the file in one transaction (all rows or none);
//          progress streams back while it runs, and cancelling rolls everything back.
// Everything is read and written for the signed-in company only.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { streamImport } from "@/lib/services/data-migration/stream";
import { ensureFixedAssetSchema } from "@/lib/services/fixed-assets/fa-schema";
import { FA_IMPORT_TARGETS, importFixedAssetRows } from "@/lib/services/fixed-assets/fa-import.service";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

export const GET = withPermission("signed-in", async (_request, _context: unknown, auth) => {
  await ensureFixedAssetSchema();
  const names = async (sql: string, params: unknown[]) =>
    [...new Set((await pool.query<{ name: string }>(sql, params)).rows.map((r) => r.name.trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    );
  const [categories, subCategories, locations, departments] = await Promise.all([
    names(`SELECT name FROM fa_categories WHERE company_id = $1 AND is_active = true`, [auth.companyId]),
    names(`SELECT name FROM fa_sub_categories WHERE company_id = $1 AND is_active = true`, [auth.companyId]),
    names(`SELECT name FROM fa_setup_lists WHERE company_id = $1 AND list_type = 'locations' AND is_active = true`, [auth.companyId]),
    names(`SELECT name FROM fa_setup_lists WHERE company_id = $1 AND list_type = 'departments' AND is_active = true`, [auth.companyId]),
  ]);
  return NextResponse.json({ categories, subCategories, locations, departments }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = withPermission("signed-in", (request, _context: unknown, auth) =>
  streamImport(request, auth, FA_IMPORT_TARGETS, importFixedAssetRows),
);
