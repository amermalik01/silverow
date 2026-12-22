// app/api/dashboard/sales/route.ts
// GET ?month=YYYY-MM — Sales Manager dashboard (needs "Sales Manager Dashboard → View"; company admins always pass).

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { SALES_DASHBOARD_PERMISSION, ensureDashboardSetup } from "@/lib/services/dashboard/dashboard-setup";
import { monthWindow, salesDashboard } from "@/lib/services/dashboard/manager-dashboard.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await ensureDashboardSetup();
    const auth = await authorize(SALES_DASHBOARD_PERMISSION);
    if (!auth.ok) return auth.response;
    const data = await salesDashboard(auth.ctx.companyId, monthWindow(req.nextUrl.searchParams.get("month")));
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load the dashboard" }, { status: 500 });
  }
}
