// app/api/hr/payroll/payslips/[id]/pdf/route.ts — GET: one payslip as a PDF (view)

import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";

import { idOf, pdfResponse, withPayroll, type IdContext } from "../../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not make the payslip", async (req, context: IdContext, auth) =>
  pdfResponse(req, await PayslipService.pdf(auth, await idOf(context))),
);
