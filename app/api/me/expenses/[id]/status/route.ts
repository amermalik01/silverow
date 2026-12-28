// app/api/me/expenses/[id]/status/route.ts
// Send my claim for approval, take it back, cancel or restore it.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimActionSchema } from "@/lib/validations/hr/expense.schema";

import { claimIdSchema, expenseErrorResponse } from "../../../../hr/expenses/_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withSelf(async (req, context: Context, self) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);
    const { action } = claimActionSchema.parse(await req.json());

    await ExpenseService.act(self, id, action);

    return NextResponse.json({ data: await ExpenseService.find(self, id) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not update your claim");
  }
});
