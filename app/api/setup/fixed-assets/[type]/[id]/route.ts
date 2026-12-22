// app/api/setup/fixed-assets/[type]/[id]/route.ts
//
// PUT / DELETE a location or department

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FixedAssetError } from "@/lib/services/fixed-assets/fa-common";
import { FaSetupService, isFaListType } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { type: string; id: string };

function listType(type: string) {
  if (!isFaListType(type)) throw new FixedAssetError("Unknown fixed assets setup list.", 404);
  return type;
}

export const PUT = faRoute<P>("admin", "Save setup list item", async ({ request, actor, params }) =>
  FaSetupService.updateItem(actor.companyId, listType(params.type), params.id, await readJson(request)),
);

export const DELETE = faRoute<P>("admin", "Delete setup list item", async ({ actor, params }) => {
  await FaSetupService.deleteItem(actor.companyId, listType(params.type), params.id);
  return { ok: true };
});
