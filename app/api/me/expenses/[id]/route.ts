// app/api/me/expenses/[id]/route.ts
// One of my own claims: open it, or change it while it is a draft or was rejected.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { expenseClaimSchema } from "@/lib/validations/hr/expense.schema";

import { claimIdSchema, expenseErrorResponse } from "../../../hr/expenses/_shared";

type Context = { params: Promise<{ id: string }> };

export const GET = withSelf(async (_req, context: Context, self) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);

    return NextResponse.json({ data: await ExpenseService.find(self, id) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load your claim");
  }
});

export const PUT = withSelf(async (req, context: Context, self) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);

    await ExpenseService.update(self, id, expenseClaimSchema.parse(await req.json()));

    return NextResponse.json({ data: await ExpenseService.find(self, id) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not save your claim");
  }
});
