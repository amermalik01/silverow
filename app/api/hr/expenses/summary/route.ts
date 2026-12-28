// app/api/hr/expenses/summary/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseSummaryService } from "@/lib/services/hr/expense-summary.service";

import { expenseErrorResponse, yearParam } from "../_shared";

export const GET = withPermission("employee_expenses.view", async (req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await ExpenseSummaryService.get(auth, yearParam(req)) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load the expense figures");
  }
});
