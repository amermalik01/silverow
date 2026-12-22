// app/api/fixed-assets/assets/listing/route.ts
//
// POST FetchParams + { register: { search, categoryId, locationId, status } } → { data, totalRecords }

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaAssetService } from "@/lib/services/fixed-assets/fa-asset.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = faRoute("view", "Load asset register", async ({ request, actor }) => {
  const body = await readJson(request);
  return FaAssetService.listing(actor.companyId, body as Parameters<typeof FaAssetService.listing>[1]);
});
