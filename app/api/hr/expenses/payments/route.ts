// app/api/hr/expenses/payments/route.ts
// Record that approved claims were paid back, or undo it. No money is moved from here.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimPaymentSchema } from "@/lib/validations/hr/expense.schema";

import { expenseErrorResponse } from "../_shared";

export const POST = withPermission("employee_expenses.post", async (req, _context: unknown, auth) => {
  try {
    const count = await ExpenseService.pay(auth, claimPaymentSchema.parse(await req.json()));

    return NextResponse.json({ data: { count } });
  } catch (err) {
    return expenseErrorResponse(err, "Could not record the payment");
  }
});
