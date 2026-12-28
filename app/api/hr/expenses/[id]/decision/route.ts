// app/api/hr/expenses/[id]/decision/route.ts
// Approve or reject a claim, or put it back to waiting (undo).

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimDecisionSchema } from "@/lib/validations/hr/expense.schema";

import { claimIdSchema, expenseErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withPermission("employee_expenses.approve", async (req, context: Context, auth) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);

    await ExpenseService.decide(auth, id, claimDecisionSchema.parse(await req.json()));

    return NextResponse.json({ data: { id } });
  } catch (err) {
    return expenseErrorResponse(err, "Could not update the claim");
  }
});
