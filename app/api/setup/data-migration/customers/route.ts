// app/api/setup/data-migration/customers/route.ts
// Data Migration → Customer. The whole file is saved in one transaction (all rows or none);
// progress streams back while it runs, and cancelling rolls everything back.

import { withPermission } from "@/lib/auth/authorize";
import { CUSTOMER_IMPORT_TARGETS, importCustomerRows } from "@/lib/services/data-migration/customer-import.service";
import { streamImport } from "@/lib/services/data-migration/stream";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

export const POST = withPermission("dm_customer.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, CUSTOMER_IMPORT_TARGETS, importCustomerRows),
);
