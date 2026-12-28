// app/api/hr/payroll/employees/route.ts — GET: the Payroll › Employees table (HR scope).

import { NextResponse } from "next/server";

import { PAYROLL_EMPLOYEE_COLUMNS, PayrollEmployeeService } from "@/lib/services/hr/payroll/payroll-employee.service";
import { tableQuerySchema } from "@/lib/validations/hr/payroll.schema";

import { ok, queryParams, withPayroll } from "../_shared";

const querySchema = tableQuerySchema(PAYROLL_EMPLOYEE_COLUMNS, "employee_code");

export const GET = withPayroll("hr_payroll.view", "Could not load the payroll employees", async (req, _c: unknown, auth) => {
  const parsed = querySchema.safeParse({ dir: "asc", ...queryParams(req) });
  if (!parsed.success) return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  return ok(await PayrollEmployeeService.list(auth, parsed.data));
});
