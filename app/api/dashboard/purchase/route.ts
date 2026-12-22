// app/api/dashboard/purchase/route.ts
// GET ?month=YYYY-MM — Purchase Manager dashboard (needs "Purchase Manager Dashboard → View"; company admins always pass).

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { PURCHASE_DASHBOARD_PERMISSION, ensureDashboardSetup } from "@/lib/services/dashboard/dashboard-setup";
import { monthWindow, purchaseDashboard } from "@/lib/services/dashboard/manager-dashboard.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await ensureDashboardSetup();
    const auth = await authorize(PURCHASE_DASHBOARD_PERMISSION);
    if (!auth.ok) return auth.response;
    const data = await purchaseDashboard(auth.ctx.companyId, monthWindow(req.nextUrl.searchParams.get("month")));
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load the dashboard" }, { status: 500 });
  }
}
