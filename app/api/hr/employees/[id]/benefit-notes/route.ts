// app/api/hr/employees/[id]/benefit-notes/route.ts
// GET: notes on the employee's Benefits tab. POST: add a note.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeBenefitService } from "@/lib/services/hr/employee-benefit.service";
import { employeeBenefitNoteSchema } from "@/lib/validations/hr/employee-benefit.schema";

import { benefitErrorResponse, visibleEmployee, type EmployeeContext } from "../benefits/_shared";

export const GET = withPermission("employees.view", async (_req, context: EmployeeContext, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    return NextResponse.json({ data: await EmployeeBenefitService.listNotes(auth.companyId, employee.id) });
  } catch (err) {
    return benefitErrorResponse(err, "Could not load notes");
  }
});

export const POST = withPermission("employees.edit", async (req, context: EmployeeContext, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    const { body } = employeeBenefitNoteSchema.parse(await req.json());
    const note = await EmployeeBenefitService.addNote(auth.companyId, employee.id, auth.userId, body);

    return NextResponse.json({ data: note }, { status: 201 });
  } catch (err) {
    return benefitErrorResponse(err, "Could not save the note");
  }
});
