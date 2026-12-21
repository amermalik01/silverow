// app/api/hr/dashboard/route.ts
// HR Dashboard figures. Whose figures come back follows the scope of hr_dashboard.view.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { HrDashboardService } from "@/lib/services/hr/hr-dashboard.service";

export const GET = withPermission("hr_dashboard.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await HrDashboardService.get(auth) });
  } catch (err) {
    console.error("[HR DASHBOARD]", err);
    return NextResponse.json({ error: "Could not load the HR dashboard" }, { status: 500 });
  }
});
