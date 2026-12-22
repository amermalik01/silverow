// app/api/fixed-assets/assets/[id]/route.ts
//
// GET / PUT / DELETE one asset

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaAssetService } from "@/lib/services/fixed-assets/fa-asset.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const GET = faRoute<P>("view", "Load asset", async ({ actor, params }) => ({ data: await FaAssetService.get(actor.companyId, params.id) }));

export const PUT = faRoute<P>("edit", "Update asset", async ({ request, actor, params }) => ({
  data: await FaAssetService.update(actor, params.id, await readJson(request)),
}));

export const DELETE = faRoute<P>("delete", "Delete asset", async ({ actor, params }) => {
  await FaAssetService.remove(actor, params.id);
  return { ok: true };
});
