// app/api/dashboard/company/cash-flow/route.ts
// GET ?from&to — cash in (customer payments) and cash out (supplier payments).

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { cashFlow } from "@/lib/services/dashboard/company-dashboard.service";
import { COMPANY_DASHBOARD_PERMISSION } from "@/lib/services/dashboard/dashboard-setup";

import { readRange } from "../../range";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await authorize(COMPANY_DASHBOARD_PERMISSION);
    if (!auth.ok) return auth.response;

    const range = readRange(req.nextUrl.searchParams);
    const data = await cashFlow(auth.ctx.companyId, range);

    return NextResponse.json({ period: range, ...data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load cash flow" }, { status: 500 });
  }
}
