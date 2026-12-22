// app/api/fixed-assets/transfers/route.ts
//
// GET ?assetId=&search=&limit= · POST → completed transfer (201)

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaTransferService } from "@/lib/services/fixed-assets/fa-transfer.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load asset transfers", async ({ request, actor }) => {
  const q = request.nextUrl.searchParams;
  return {
    data: await FaTransferService.list(actor.companyId, {
      assetId: q.get("assetId"),
      search: q.get("search") ?? "",
      limit: Number(q.get("limit")) || 50,
    }),
  };
});

export const POST = faRoute("create", "Create asset transfer",
  async ({ request, actor }) => ({ data: await FaTransferService.create(actor, await readJson(request)) }),
  { status: 201 },
);
