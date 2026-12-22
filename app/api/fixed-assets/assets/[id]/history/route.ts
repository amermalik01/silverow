// app/api/fixed-assets/assets/[id]/history/route.ts
//
// GET the asset's history

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaAssetService } from "@/lib/services/fixed-assets/fa-asset.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute<{ id: string }>("view", "Load asset history", async ({ actor, params }) => ({
  data: await FaAssetService.history(actor.companyId, params.id),
}));
