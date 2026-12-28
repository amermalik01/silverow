// app/api/hr/payroll/employees/[id]/route.ts — GET / PUT an employee's payroll profile and pay elements.

import { PayrollEmployeeService } from "@/lib/services/hr/payroll/payroll-employee.service";
import { payrollIdSchema, payrollProfileSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll, type IdContext } from "../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the employee's payroll", async (_req, { params }: IdContext, auth) =>
  ok(await PayrollEmployeeService.get(auth, payrollIdSchema.parse((await params).id))),
);

export const PUT = withPayroll("hr_payroll.edit", "Could not save the employee's payroll", async (req, { params }: IdContext, auth) => {
  const id = payrollIdSchema.parse((await params).id);
  await PayrollEmployeeService.save(auth, id, payrollProfileSchema.parse(await req.json()));
  return ok(await PayrollEmployeeService.get(auth, id));
});
