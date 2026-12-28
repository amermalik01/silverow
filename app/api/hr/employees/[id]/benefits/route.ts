// app/api/hr/employees/[id]/benefits/route.ts
// GET: the employee's benefits. POST: add one.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeBenefitService } from "@/lib/services/hr/employee-benefit.service";
import { employeeBenefitSchema } from "@/lib/validations/hr/employee-benefit.schema";

import { benefitErrorResponse, visibleEmployee, type EmployeeContext } from "./_shared";

export const GET = withPermission("employees.view", async (_req, context: EmployeeContext, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    return NextResponse.json({ data: await EmployeeBenefitService.list(auth.companyId, employee.id) });
  } catch (err) {
    return benefitErrorResponse(err, "Could not load benefits");
  }
});

export const POST = withPermission("employees.edit", async (req, context: EmployeeContext, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    const input = employeeBenefitSchema.parse(await req.json());
    const [benefit] = await EmployeeBenefitService.addMany(null, auth.companyId, employee.id, auth.userId, [input]);

    return NextResponse.json({ data: benefit }, { status: 201 });
  } catch (err) {
    return benefitErrorResponse(err, "Could not add the benefit");
  }
});
