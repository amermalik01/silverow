// app/api/hr/payroll/runs/[id]/payslips/[payslipId]/route.ts — PUT: basic pay and one-off lines; DELETE: take off the run.

import { PayRunService } from "@/lib/services/hr/payroll/pay-run.service";
import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";
import { payrollIdSchema, payslipEditSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll, type PayslipContext } from "../../../../_shared";

export const PUT = withPayroll("hr_payroll.edit", "Could not save the payslip", async (req, { params }: PayslipContext, auth) => {
  const p = await params;
  const id = payrollIdSchema.parse(p.id);
  const payslipId = payrollIdSchema.parse(p.payslipId);
  await PayRunService.editPayslip(auth, id, payslipId, payslipEditSchema.parse(await req.json()));
  return ok(await PayslipService.get(auth, payslipId));
});

export const DELETE = withPayroll("hr_payroll.edit", "Could not take the payslip off the run", async (_req, { params }: PayslipContext, auth) => {
  const p = await params;
  await PayRunService.removePayslip(auth, payrollIdSchema.parse(p.id), payrollIdSchema.parse(p.payslipId));
  return ok({ deleted: true });
});
