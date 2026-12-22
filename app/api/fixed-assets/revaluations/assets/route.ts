// app/api/fixed-assets/revaluations/assets/route.ts
//
// POST { ids?: string[], asset_nos?: string[] } → { data: assets with current book value, notFound: asset nos }
// Used by "Select Assets" and "Import" on the Revaluation screen (disposed assets are left out).

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaRevaluationService } from "@/lib/services/fixed-assets/fa-revaluation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = faRoute("view", "Load assets for revaluation", async ({ request, actor }) => {
  const body = await readJson(request);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 1000) : []);
  return FaRevaluationService.assets(actor.companyId, { ids: list(body.ids), assetNos: list(body.asset_nos) });
});
