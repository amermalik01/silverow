// app/api/setup/data-migration/suppliers/route.ts
// Data Migration → Supplier. The whole file is saved in one transaction (all rows or none);
// progress streams back while it runs, and cancelling rolls everything back.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { importSupplierRows, SUPPLIER_IMPORT_TARGETS } from "@/lib/services/data-migration/supplier-import.service";
import { loadImportLists } from "@/lib/services/data-migration/shared";
import { streamImport } from "@/lib/services/data-migration/stream";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

/** Your Setup values for the template's dropdowns. Getting the template is part of importing, so it needs the same permission. */
export const GET = withPermission("dm_supplier.create", async (_request, _context: unknown, auth) =>
  NextResponse.json({
    lists: await loadImportLists(auth.companyId, [
      "currencies",
      "purchase_payment_terms",
      "purchase_payment_methods",
      "purchase_posting_groups",
      "vat_business_groups",
      "bank_accounts",
      "gl_posting_accounts",
    ]),
  }),
);

export const POST = withPermission("dm_supplier.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, SUPPLIER_IMPORT_TARGETS, importSupplierRows),
);
