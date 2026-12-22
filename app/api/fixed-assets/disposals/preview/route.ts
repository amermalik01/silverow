// app/api/fixed-assets/disposals/preview/route.ts
//
// GET ?assetId=&value= → cost, accumulated, book value, gain/loss

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaDisposalService } from "@/lib/services/fixed-assets/fa-disposal.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Preview asset disposal", async ({ request, actor }) => {
  const q = request.nextUrl.searchParams;
  return { data: await FaDisposalService.preview(actor.companyId, q.get("assetId") ?? "", Number(q.get("value")) || 0) };
});
