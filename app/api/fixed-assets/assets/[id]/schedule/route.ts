// app/api/fixed-assets/assets/[id]/schedule/route.ts
//
// GET posted + projected monthly depreciation of the asset

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaAssetService } from "@/lib/services/fixed-assets/fa-asset.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute<{ id: string }>("view", "Load depreciation schedule", async ({ actor, params }) => ({
  data: await FaAssetService.schedule(actor.companyId, params.id),
}));
