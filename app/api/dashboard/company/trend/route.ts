// app/api/dashboard/company/trend/route.ts
// GET ?year=2026 — income vs expenses per month.

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { monthlyTrend } from "@/lib/services/dashboard/company-dashboard.service";
import { COMPANY_DASHBOARD_PERMISSION } from "@/lib/services/dashboard/dashboard-setup";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await authorize(COMPANY_DASHBOARD_PERMISSION);
    if (!auth.ok) return auth.response;

    const thisYear = new Date().getFullYear();
    const asked = Number(req.nextUrl.searchParams.get("year"));
    const year = Number.isInteger(asked) && asked >= 2000 && asked <= thisYear + 1 ? asked : thisYear;

    const data = await monthlyTrend(auth.ctx.companyId, year);

    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load income and expenses" }, { status: 500 });
  }
}
