// app/api/setup/data-migration/customers/route.ts
// Data Migration → Customer.
//   GET  – your Setup values for the template's dropdowns (currencies, salespeople, payment terms…).
//   POST – imports the file. The whole file is saved in one transaction (all rows or none);
//          progress streams back while it runs, and cancelling rolls everything back.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { CUSTOMER_IMPORT_TARGETS, importCustomerRows } from "@/lib/services/data-migration/customer-import.service";
import { loadImportLists } from "@/lib/services/data-migration/shared";
import { streamImport } from "@/lib/services/data-migration/stream";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

/** Getting the template is part of importing, so it needs the same permission. */
export const GET = withPermission("dm_customer.create", async (_request, _context: unknown, auth) =>
  NextResponse.json({
    lists: await loadImportLists(auth.companyId, [
      "currencies",
      "employees",
      "sales_payment_terms",
      "sales_payment_methods",
      "sales_posting_groups",
      "vat_business_groups",
    ]),
  }),
);

export const POST = withPermission("dm_customer.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, CUSTOMER_IMPORT_TARGETS, importCustomerRows),
);
