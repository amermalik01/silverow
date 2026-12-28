// app/api/me/expenses/route.ts
// My own expense claims. Only a login is needed; everything is limited to the person's own employee record.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimQuerySchema, expenseClaimSchema } from "@/lib/validations/hr/expense.schema";

import { expenseErrorResponse, queryParams } from "../../hr/expenses/_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const filter = claimQuerySchema.parse(queryParams(req));

    return NextResponse.json({ data: await ExpenseService.list(self, filter) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load your expense claims");
  }
});

export const POST = withSelf(async (req, _context: unknown, self) => {
  try {
    const input = expenseClaimSchema.parse(await req.json());
    const id = await ExpenseService.create(self, input);

    return NextResponse.json({ data: await ExpenseService.find(self, id) }, { status: 201 });
  } catch (err) {
    return expenseErrorResponse(err, "Could not save your claim");
  }
});
