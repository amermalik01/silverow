// app/api/fixed-assets/assets/route.ts
//
// GET  ?search=&categoryId=&locationId=&status= → { data: summary }   POST → the new asset (201)

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaAssetService } from "@/lib/services/fixed-assets/fa-asset.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load assets summary", async ({ request, actor }) => {
  const q = request.nextUrl.searchParams;
  return {
    data: await FaAssetService.summary(actor.companyId, {
      search: q.get("search") ?? "",
      categoryId: q.get("categoryId"),
      locationId: q.get("locationId"),
      status: (q.get("status") as never) ?? null,
    }),
  };
});

export const POST = faRoute("create", "Create asset",
  async ({ request, actor }) => ({ data: await FaAssetService.create(actor, await readJson(request)) }),
  { status: 201 },
);
