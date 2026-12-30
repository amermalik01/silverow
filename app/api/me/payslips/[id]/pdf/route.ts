// app/api/me/payslips/[id]/pdf/route.ts — GET: one of my payslips as a PDF.

import { withSelf } from "@/lib/auth/self";
import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";

import { idOf, payrollErrorResponse, pdfResponse, type IdContext } from "@/app/api/hr/payroll/_shared";

export const GET = withSelf(async (req, context: IdContext, self) => {
  try {
    return pdfResponse(req, await PayslipService.myPdf(self, await idOf(context)));
  } catch (err) {
    return payrollErrorResponse(err, "Could not load the payslip");
  }
});
