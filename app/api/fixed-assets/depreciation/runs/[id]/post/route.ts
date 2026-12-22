// app/api/fixed-assets/depreciation/runs/[id]/post/route.ts
//
// POST: post a draft run to the G/L

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaDepreciationService } from "@/lib/services/fixed-assets/fa-depreciation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = faRoute<{ id: string }>("post", "Post depreciation run", async ({ actor, params }) => ({
  data: await FaDepreciationService.postRun(actor, params.id),
}));
