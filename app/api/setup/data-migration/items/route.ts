// app/api/setup/data-migration/items/route.ts
// Data Migration → Items.
//   GET  – your Setup values for the template's dropdowns (units, categories, brands, VAT rates).
//   POST – imports the file. The whole file is saved in one transaction (all rows or none);
//          progress streams back while it runs, and cancelling rolls everything back.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { importItemRows, ITEM_IMPORT_TARGETS } from "@/lib/services/data-migration/item-import.service";
import { loadImportLists } from "@/lib/services/data-migration/shared";
import { streamImport } from "@/lib/services/data-migration/stream";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

/** Getting the template is part of importing, so it needs the same permission. */
export const GET = withPermission("dm_items.create", async (_request, _context: unknown, auth) =>
  NextResponse.json({
    lists: await loadImportLists(auth.companyId, ["item_categories", "item_brands", "vat_product_groups", "uoms"]),
  }),
);

export const POST = withPermission("dm_items.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, ITEM_IMPORT_TARGETS, importItemRows),
);
