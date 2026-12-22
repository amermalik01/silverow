// app/api/setup/fixed-assets/categories/[id]/route.ts
//
// PUT / DELETE an asset category

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaSetupService } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const PUT = faRoute<P>("admin", "Save asset category", async ({ request, actor, params }) =>
  FaSetupService.saveCategory(actor.companyId, await readJson(request), params.id),
);

export const DELETE = faRoute<P>("admin", "Delete asset category", async ({ actor, params }) => {
  await FaSetupService.deleteCategory(actor.companyId, params.id);
  return { ok: true };
});
