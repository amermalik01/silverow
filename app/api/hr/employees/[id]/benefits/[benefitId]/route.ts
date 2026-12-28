// app/api/hr/employees/[id]/benefits/[benefitId]/route.ts
// PUT: change a benefit. DELETE: take it off the employee (kept on record, not deleted).

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeBenefitService } from "@/lib/services/hr/employee-benefit.service";
import { employeeBenefitSchema } from "@/lib/validations/hr/employee-benefit.schema";

import { benefitErrorResponse, visibleEmployee } from "../_shared";

type Context = { params: Promise<{ id: string; benefitId: string }> };

const notFound = () => NextResponse.json({ error: "Benefit not found" }, { status: 404 });

export const PUT = withPermission("employees.edit", async (req, context: Context, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    const benefitId = z.guid().safeParse((await context.params).benefitId);
    if (!benefitId.success) return notFound();

    const input = employeeBenefitSchema.parse(await req.json());
    const benefit = await EmployeeBenefitService.update(auth.companyId, employee.id, benefitId.data, auth.userId, input);

    return benefit ? NextResponse.json({ data: benefit }) : notFound();
  } catch (err) {
    return benefitErrorResponse(err, "Could not save the benefit");
  }
});

export const DELETE = withPermission("employees.edit", async (_req, context: Context, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    const benefitId = z.guid().safeParse((await context.params).benefitId);
    if (!benefitId.success) return notFound();

    const removed = await EmployeeBenefitService.remove(auth.companyId, employee.id, benefitId.data, auth.userId);
    return removed ? NextResponse.json({ data: { id: benefitId.data } }) : notFound();
  } catch (err) {
    return benefitErrorResponse(err, "Could not remove the benefit");
  }
});
