// app/api/setup/data-migration/suppliers/route.ts
// Data Migration → Supplier. The whole file is saved in one transaction (all rows or none);
// progress streams back while it runs, and cancelling rolls everything back.

import { withPermission } from "@/lib/auth/authorize";
import { importSupplierRows, SUPPLIER_IMPORT_TARGETS } from "@/lib/services/data-migration/supplier-import.service";
import { streamImport } from "@/lib/services/data-migration/stream";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

export const POST = withPermission("dm_supplier.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, SUPPLIER_IMPORT_TARGETS, importSupplierRows),
);
