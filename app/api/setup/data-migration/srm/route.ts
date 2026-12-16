// app/api/setup/data-migration/srm/route.ts
// Data Migration → Supplier Prospects (SRM): one file with General, Contacts, Locations and Notes tabs,
// linked by Previous Code like CRM prospects. The whole file is saved in one transaction (all rows or
// none); progress streams back while it runs, and cancelling rolls everything back.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { loadImportLists } from "@/lib/services/data-migration/shared";
import { streamImport } from "@/lib/services/data-migration/stream";
import { importSrmRows, SRM_IMPORT_TARGETS } from "@/lib/services/data-migration/supplier-import.service";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

/** Your Setup values for the template's dropdowns. Getting the template is part of importing, so it needs the same permission. */
export const GET = withPermission("dm_srm.create", async (_request, _context: unknown, auth) =>
  NextResponse.json({ lists: await loadImportLists(auth.companyId, ["currencies"]) }),
);

export const POST = withPermission("dm_srm.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, SRM_IMPORT_TARGETS, importSrmRows),
);
