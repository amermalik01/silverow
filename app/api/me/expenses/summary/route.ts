// app/api/me/expenses/summary/route.ts

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ExpenseSummaryService } from "@/lib/services/hr/expense-summary.service";

import { expenseErrorResponse, yearParam } from "../../../hr/expenses/_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: await ExpenseSummaryService.get(self, yearParam(req)) });
  } catch (err) {
    return expenseErrorResponse(err, "Could not load your expense figures");
  }
});
