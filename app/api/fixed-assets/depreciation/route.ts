// app/api/fixed-assets/depreciation/route.ts
//
// GET ?period=YYYY-MM&categoryId=&locationId=&method=&search=&show=due|due_only|posted|all → schedule, summary, run, journal preview

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FA_SCHEDULE_SHOW, FaDepreciationService, type FaScheduleShow } from "@/lib/services/fixed-assets/fa-depreciation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load depreciation schedule", async ({ request, actor }) => {
  const q = request.nextUrl.searchParams;
  const now = new Date();
  const period = q.get("period") || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return {
    data: await FaDepreciationService.schedule(actor.companyId, period, {
      categoryId: q.get("categoryId"),
      locationId: q.get("locationId"),
      method: q.get("method"),
      search: q.get("search"),
      show: FA_SCHEDULE_SHOW.includes(q.get("show") as FaScheduleShow) ? (q.get("show") as FaScheduleShow) : "due",
    }),
  };
});
