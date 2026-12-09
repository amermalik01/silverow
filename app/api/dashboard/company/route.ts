// app/api/dashboard/company/route.ts
// GET ?from=yyyy-MM-dd&to=yyyy-MM-dd — company dashboard (needs company_dashboard.view).

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import {
  currencyCode,
  financeKpis,
  operations,
  receivablesPayables,
  recentTransactions,
  salesOrderKpi,
} from "@/lib/services/dashboard/company-dashboard.service";
import { COMPANY_DASHBOARD_PERMISSION, ensureDashboardSetup } from "@/lib/services/dashboard/dashboard-setup";

import { readRange } from "../range";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await ensureDashboardSetup();

    const auth = await authorize(COMPANY_DASHBOARD_PERMISSION);
    if (!auth.ok) return auth.response;

    const { companyId } = auth.ctx;
    const range = readRange(req.nextUrl.searchParams);

    const [currency, finance, salesOrders, balances, recent, ops] = await Promise.all([
      currencyCode(companyId),
      financeKpis(companyId, range),
      salesOrderKpi(companyId, range),
      receivablesPayables(companyId),
      recentTransactions(companyId, 6),
      operations(companyId),
    ]);

    return NextResponse.json(
      {
        period: range,
        currencyCode: currency,
        basis: finance.basis,
        kpis: { ...finance, salesOrders: salesOrders.count, salesOrdersChange: salesOrders.change },
        balances,
        recent,
        operations: ops,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load the dashboard" }, { status: 500 });
  }
}
