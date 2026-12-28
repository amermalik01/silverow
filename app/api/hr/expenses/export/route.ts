// app/api/hr/expenses/export/route.ts
// The filtered claims, one row per expense line, as a CSV file that opens straight in Excel.

import { withPermission } from "@/lib/auth/authorize";
import { ExpenseService } from "@/lib/services/hr/expense.service";
import { claimQuerySchema } from "@/lib/validations/hr/expense.schema";
import type { ClaimStatus } from "@/types/hr/expense";

import { expenseErrorResponse, queryParams } from "../_shared";

const STATUS_LABEL: Record<ClaimStatus, string> = {
  draft: "Draft",
  pending: "Waiting for approval",
  approved: "Approved, to be paid",
  rejected: "Rejected",
  reimbursed: "Reimbursed",
  cancelled: "Cancelled",
};

const HEADER = [
  "Claim no", "Employee", "Code", "Department", "Claim", "Project / cost centre", "Status", "Date", "Category",
  "Merchant", "Details", "Miles", "Currency", "Net", "VAT", "Total", "Over policy", "Decided by", "Paid on",
  "Payment reference",
];

function cell(value: string | number | null): string {
  if (typeof value === "number") return String(value);
  const text = value ?? "";
  // Quote everything and neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const GET = withPermission("employee_expenses.export", async (req, _context: unknown, auth) => {
  try {
    const filter = claimQuerySchema.parse(queryParams(req));
    const claims = await ExpenseService.listAll(auth, filter);
    const lines = await ExpenseService.lines(claims.map((c) => c.id));
    const byClaim = Map.groupBy(lines, (l) => l.claim_id);

    const rows = claims.flatMap((c) =>
      (byClaim.get(c.id) ?? []).map((l) =>
        [
          c.claim_no, c.employee_name, c.employee_code, c.department_name, c.title, c.reference, STATUS_LABEL[c.status],
          l.expense_date, l.category_name, l.merchant, l.details, l.miles, c.currency, l.net, l.vat, l.total,
          l.over_limit, c.decided_by_name, c.paid_on, c.payment_reference,
        ]
          .map(cell)
          .join(","),
      ),
    );

    return new Response(`\uFEFF${[HEADER.map(cell).join(","), ...rows].join("\r\n")}\r\n`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="expenses-${filter.year ?? "all"}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return expenseErrorResponse(err, "Could not export the claims");
  }
});
