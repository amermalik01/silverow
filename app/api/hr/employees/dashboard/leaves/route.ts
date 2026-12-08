// app/api/hr/employees/dashboard/leaves/route.ts
// HR dashboard leaves widget (?period=this_month|last_month|last_30_days|this_year|last_year).

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import {
  DASHBOARD_PERIODS,
  HrDashboardInsightsService,
  type DashboardPeriod,
} from "@/lib/services/hr/hr-dashboard-insights.service";

export const GET = withPermission("hr_leave.view", async (req, _context: unknown, auth) => {
  try {
    const raw = new URL(req.url).searchParams.get("period") ?? "";
    const period: DashboardPeriod = (DASHBOARD_PERIODS as readonly string[]).includes(raw)
      ? (raw as DashboardPeriod)
      : "this_month";

    const data = await HrDashboardInsightsService.leaves(auth, period);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[HR DASHBOARD leaves]", err);
    return NextResponse.json({ error: "Could not load leaves figures" }, { status: 500 });
  }
});
