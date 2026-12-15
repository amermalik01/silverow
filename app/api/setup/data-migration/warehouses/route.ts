// app/api/setup/data-migration/warehouses/route.ts
// Data Migration → Warehouses. The whole file is saved in one transaction (all rows or none);
// progress streams back while it runs, and cancelling rolls everything back.

import { withPermission } from "@/lib/auth/authorize";
import { streamImport } from "@/lib/services/data-migration/stream";
import { importWarehouseRows, WAREHOUSE_IMPORT_TARGETS } from "@/lib/services/data-migration/warehouse-import.service";

export const dynamic = "force-dynamic";
/** Large files take a while; the transaction has to finish inside one request. */
export const maxDuration = 300;

export const POST = withPermission("dm_warehouses.create", (request, _context: unknown, auth) =>
  streamImport(request, auth, WAREHOUSE_IMPORT_TARGETS, importWarehouseRows),
);
