// app/api/me/payslips/[id]/route.ts — GET one of my payslips.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";
import { payrollIdSchema } from "@/lib/validations/hr/payroll.schema";

import { payrollErrorResponse } from "@/app/api/hr/payroll/_shared";

export const GET = withSelf(async (_req, { params }: { params: Promise<{ id: string }> }, self) => {
  try {
    return NextResponse.json({ data: await PayslipService.myPayslip(self, payrollIdSchema.parse((await params).id)) });
  } catch (err) {
    return payrollErrorResponse(err, "Could not load the payslip");
  }
});
