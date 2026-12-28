// app/api/hr/expenses/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimQuerySchema, expenseClaimSchema } from "@/lib/validations/hr/expense.schema";

import { expenseErrorResponse, queryParams } from "./_shared";

export const GET = withPermission("employee_expenses.view", async (req, _context: unknown, auth) => {
  try {
    const filter = claimQuerySchema.parse(queryParams(req));

    return NextResponse.json({ data: await ExpenseService.list(auth, filter) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load the expense claims");
  }
});

export const POST = withPermission("employee_expenses.create", async (req, _context: unknown, auth) => {
  try {
    const input = expenseClaimSchema.parse(await req.json());
    const id = await ExpenseService.create(auth, input);

    return NextResponse.json({ data: await ExpenseService.find(auth, id) }, { status: 201 });
  } catch (err) {
    return expenseErrorResponse(err, "Could not save the claim");
  }
});
