// app/api/me/expenses/options/route.ts

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ExpenseService } from "@/lib/services/hr/expense.service";

import { expenseErrorResponse } from "../../../hr/expenses/_shared";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: await ExpenseService.options(self) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load the expense options");
  }
});
