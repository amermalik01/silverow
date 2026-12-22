// app/api/fixed-assets/depreciation/runs/[id]/route.ts
//
// GET a run with its entries · DELETE a draft run

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaDepreciationService } from "@/lib/services/fixed-assets/fa-depreciation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const GET = faRoute<P>("view", "Load depreciation run", async ({ actor, params }) => ({
  data: await FaDepreciationService.getRun(actor.companyId, params.id),
}));

export const DELETE = faRoute<P>("delete", "Delete depreciation run", async ({ actor, params }) => {
  await FaDepreciationService.deleteRun(actor.companyId, params.id);
  return { ok: true };
});
