// app/api/fixed-assets/revaluations/[id]/route.ts
//
// GET · PUT (draft; { post: true } posts it too) · DELETE (draft only)

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaRevaluationService } from "@/lib/services/fixed-assets/fa-revaluation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const GET = faRoute<P>("view", "Load asset revaluation", async ({ actor, params }) => ({
  data: await FaRevaluationService.get(actor.companyId, params.id),
}));

export const PUT = faRoute<P>("edit", "Update asset revaluation", async ({ request, actor, params, require }) => {
  const body = await readJson(request);
  if (body.post === true) await require("post");
  return { data: await FaRevaluationService.update(actor, params.id, body) };
});

export const DELETE = faRoute<P>("delete", "Delete asset revaluation", async ({ actor, params }) => FaRevaluationService.remove(actor, params.id));
