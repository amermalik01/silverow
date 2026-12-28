// app/api/hr/expenses/options/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseService } from "@/lib/services/hr/expense.service";

import { expenseErrorResponse } from "../_shared";

export const GET = withPermission("employee_expenses.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await ExpenseService.options(auth) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load the expense options");
  }
});
