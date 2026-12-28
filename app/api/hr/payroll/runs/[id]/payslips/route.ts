// app/api/hr/payroll/runs/[id]/payslips/route.ts — POST { employee_ids }: add people to a draft run.

import { PayRunService } from "@/lib/services/hr/payroll/pay-run.service";
import { addEmployeesSchema, payrollIdSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll, type IdContext } from "../../../_shared";

export const POST = withPayroll("hr_payroll.edit", "Could not add the employees", async (req, { params }: IdContext, auth) => {
  const id = payrollIdSchema.parse((await params).id);
  await PayRunService.addEmployees(auth, id, addEmployeesSchema.parse(await req.json()).employee_ids);
  return ok(await PayRunService.get(auth, id));
});
