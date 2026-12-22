// app/api/fixed-assets/disposals/route.ts
//
// GET ?assetId=&search=&limit= · POST { ..., post? } → disposal (201)

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaDisposalService } from "@/lib/services/fixed-assets/fa-disposal.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load asset disposals", async ({ request, actor }) => {
  const q = request.nextUrl.searchParams;
  return {
    data: await FaDisposalService.list(actor.companyId, {
      assetId: q.get("assetId"),
      search: q.get("search") ?? "",
      limit: Number(q.get("limit")) || 50,
    }),
  };
});

export const POST = faRoute("create", "Create asset disposal",
  async ({ request, actor, require }) => {
    const body = await readJson(request);
    // Posting straight away needs the Post permission as well
    if (body.post === true) await require("post");
    return { data: await FaDisposalService.create(actor, body) };
  },
  { status: 201 },
);
