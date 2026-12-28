// app/api/hr/expenses/settings/route.ts
// The expense policy: when a receipt is needed, and the company's own notes. Read through /options.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseSettingsService } from "@/lib/services/hr/expense-settings.service";
import { expenseSettingsSchema } from "@/lib/validations/hr/expense.schema";

import { expenseErrorResponse } from "../_shared";

export const PUT = withPermission("employee_expenses.edit", async (req, _context: unknown, auth) => {
  try {
    const input = expenseSettingsSchema.parse(await req.json());

    return NextResponse.json({ data: await ExpenseSettingsService.save(auth.companyId, auth.userId, input) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not save the expense policy");
  }
});
