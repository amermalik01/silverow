// app/api/fixed-assets/revaluations/[id]/post/route.ts
//
// POST: post a draft revaluation (G/L journal + asset values)

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaRevaluationService } from "@/lib/services/fixed-assets/fa-revaluation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = faRoute<{ id: string }>("post", "Post asset revaluation", async ({ actor, params }) => ({
  data: await FaRevaluationService.post(actor, params.id),
}));
