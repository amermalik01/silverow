// app/api/hr/expenses/[id]/status/route.ts
// Send a claim for approval, take it back, cancel or restore it.

import { NextResponse } from "next/server";

import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimActionSchema } from "@/lib/validations/hr/expense.schema";

import { claimIdSchema, expenseErrorResponse, withClaimChange } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withClaimChange(async (req, context: Context, auth, ownDraftsOnly) => {
  try {
    const id = claimIdSchema.parse((await context.params).id);
    const { action } = claimActionSchema.parse(await req.json());

    await ExpenseService.act(auth, id, action, ownDraftsOnly);

    return NextResponse.json({ data: await ExpenseService.find(auth, id) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not update the claim");
  }
});
