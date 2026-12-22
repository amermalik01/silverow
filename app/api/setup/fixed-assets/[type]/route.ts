// app/api/setup/fixed-assets/[type]/route.ts
//
// type = locations | departments · GET ?search=&active=1 → rows (array) · POST { name, code? }

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FixedAssetError } from "@/lib/services/fixed-assets/fa-common";
import { FaSetupService, isFaListType } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { type: string };

function listType(type: string) {
  if (!isFaListType(type)) throw new FixedAssetError("Unknown fixed assets setup list.", 404);
  return type;
}

export const GET = faRoute<P>("view", "Load setup list", async ({ request, actor, params }) => {
  const q = request.nextUrl.searchParams;
  return FaSetupService.listItems(actor.companyId, listType(params.type), {
    search: q.get("search") ?? "",
    activeOnly: q.get("active") === "1",
  });
});

export const POST = faRoute<P>("create", "Save setup list item",
  async ({ request, actor, params }) => FaSetupService.createItem(actor.companyId, listType(params.type), await readJson(request)),
  { status: 201 },
);
