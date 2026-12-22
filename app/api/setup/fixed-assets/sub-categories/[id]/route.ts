// app/api/setup/fixed-assets/sub-categories/[id]/route.ts
//
// PUT / DELETE an asset sub-category

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaSetupService } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const PUT = faRoute<P>("admin", "Save asset sub-category", async ({ request, actor, params }) =>
  FaSetupService.saveSubCategory(actor.companyId, await readJson(request), params.id),
);

export const DELETE = faRoute<P>("admin", "Delete asset sub-category", async ({ actor, params }) => {
  await FaSetupService.deleteSubCategory(actor.companyId, params.id);
  return { ok: true };
});
