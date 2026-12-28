// app/api/hr/expenses/categories/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseSettingsService } from "@/lib/services/hr/expense-settings.service";
import { expenseCategorySchema } from "@/lib/validations/hr/expense.schema";

import { expenseErrorResponse } from "../_shared";

export const POST = withPermission("employee_expenses.edit", async (req, _context: unknown, auth) => {
  try {
    const input = expenseCategorySchema.parse(await req.json());

    return NextResponse.json({ data: await ExpenseSettingsService.addCategory(auth.companyId, input) }, { status: 201 });
  } catch (err) {
    return expenseErrorResponse(err, "Could not add the category");
  }
});
