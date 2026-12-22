// app/api/reports/rebates/route.ts
//
// Reports › Customer Rebate / Supplier Rebate.
//   POST { side: "SALES" | "PURCHASE", from, to, partyIds?, status?: "EARNED" | "SETTLED" | "ALL" }
//     → rebates earned in the period, grouped party → agreement → invoice lines.
// Needs "Customer Rebate Report → View" (SALES) or "Supplier Rebate Report → View" (PURCHASE);
// company admins always pass.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { RebateError } from "@/lib/services/rebates/rebate.service";
import {
  REBATE_REPORT_PERMISSION,
  RebateReportService,
  ensureRebateReportPermissions,
  parseRebateReportFilters,
} from "@/lib/services/rebates/rebate-report.service";

export const dynamic = "force-dynamic";

// Listed on Setup › Roles as soon as the server starts using it
void ensureRebateReportPermissions();

export async function POST(req: Request) {
  try {
    const filters = parseRebateReportFilters(await req.json().catch(() => null));
    const auth = await authorize(REBATE_REPORT_PERMISSION[filters.side].view);
    if (!auth.ok) return auth.response;
    const result = await RebateReportService.run(auth.ctx.companyId, filters);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RebateError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Rebate report error:", error);
    return NextResponse.json({ error: "Failed to generate the report." }, { status: 500 });
  }
}
