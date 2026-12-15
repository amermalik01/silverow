// app/api/setup/data-migration/prospects/route.ts
// Data Migration → Prospects (CRM).
//   GET  – your Setup values for the template's dropdowns (sources, currencies, VAT groups).
//   POST – imports the file. The whole file is saved in one transaction (all rows or none);
//          progress streams back while it runs, and cancelling rolls everything back.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { importProspectRows, PROSPECT_IMPORT_TARGETS } from "@/lib/services/data-migration/prospect-import.service";
import { loadImportLists } from "@/lib/services/data-migration/shared";
import { streamImport } from "@/lib/services/data-migration/stream";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

/** Getting the template is part of importing, so it needs the same permission. */
export const GET = withPermission("dm_crm.create", async (_request, _context: unknown, auth) =>
  NextResponse.json({ lists: await loadImportLists(auth.companyId, ["sources", "currencies", "vat_business_groups"]) }),
);

export const POST = withPermission("dm_crm.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, PROSPECT_IMPORT_TARGETS, importProspectRows),
);
