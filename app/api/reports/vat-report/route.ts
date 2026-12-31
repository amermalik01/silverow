// app/api/reports/vat-report/route.ts
// POST { fromDate, toDate, vatStatus: "open" | "closed" | "all", includeOpenBefore, view? }
// → the nine VAT return boxes, the detailed entries and the open entries before "from".
// PDF and Excel are made in the browser from this data.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { VatReportError, VatReportService } from "@/lib/services/reports/vat-report.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const access = await authorize("signed-in");
  if (!access.ok) return access.response;
  try {
    const body = await request.json().catch(() => ({}));
    const data = await VatReportService.run(access.ctx.companyId, body);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof VatReportError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[VAT REPORT]", err);
    return NextResponse.json({ error: "The VAT report could not be produced. Please try again." }, { status: 500 });
  }
}
