// app/api/hr/expenses/categories/[id]/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseSettingsService } from "@/lib/services/hr/expense-settings.service";
import { expenseCategorySchema } from "@/lib/validations/hr/expense.schema";

import { expenseErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

export const PUT = withPermission("employee_expenses.edit", async (req, context: Context, auth) => {
  try {
    const id = z.guid("Unknown category").parse((await context.params).id);
    const input = expenseCategorySchema.parse(await req.json());

    return NextResponse.json({ data: await ExpenseSettingsService.updateCategory(auth.companyId, id, input) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not save the category");
  }
});
