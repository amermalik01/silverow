// app/api/hr/expenses/[id]/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { expenseClaimSchema } from "@/lib/validations/hr/expense.schema";

import { claimIdSchema, expenseErrorResponse, withClaimChange } from "../_shared";

type Context = { params: Promise<{ id: string }> };

export const GET = withPermission("employee_expenses.view", async (_req, context: Context, auth) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);

    return NextResponse.json({ data: await ExpenseService.find(auth, id) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load the claim");
  }
});

export const PUT = withClaimChange(async (req, context: Context, auth, ownDraftsOnly) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);
    const input = expenseClaimSchema.parse(await req.json());

    await ExpenseService.update(auth, id, input, ownDraftsOnly);

    return NextResponse.json({ data: await ExpenseService.find(auth, id) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not save the claim");
  }
});
