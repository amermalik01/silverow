// app/api/me/payslips/route.ts — GET: my payslips (posted periods whose payslips were generated).

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";

import { payrollErrorResponse } from "@/app/api/hr/payroll/_shared";

export const GET = withSelf(async (_req, _c: unknown, self) => {
  try {
    return NextResponse.json({ data: await PayslipService.mine(self) });
  } catch (err) {
    return payrollErrorResponse(err, "Could not load your payslips");
  }
});
