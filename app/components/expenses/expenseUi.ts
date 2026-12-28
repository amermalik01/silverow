// app/components/expenses/expenseUi.ts
// Shared by HR → Expenses and Employee Portal → My Expenses.

import { format, parseISO } from "date-fns";

import type { ClaimStatus, PayBy } from "@/types/hr/expense";
import type { LeaveColor } from "@/types/hr/leave";

export const CLAIM_STATUS_STYLES: Record<ClaimStatus, { label: string; className: string }> = {
  draft: {
    label: "Draft",
    className: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  },
  pending: {
    label: "Waiting for approval",
    className: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
  },
  approved: {
    label: "Approved · to pay",
    className: "bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
  },
  rejected: {
    label: "Rejected",
    className: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
  },
  reimbursed: {
    label: "Reimbursed",
    className: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-slate-100 text-slate-500 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
  },
};

export const PAY_BY_LABEL: Record<PayBy, string> = { bank_transfer: "Bank transfer", payroll: "With payroll" };

/** The category colours for charts, which can't use class names. */
export const CHART_COLORS: Record<LeaveColor, string> = {
  emerald: "#15803d",
  sky: "#0284c7",
  amber: "#ca8a04",
  rose: "#e11d48",
  violet: "#7c3aed",
  teal: "#0d9488",
  orange: "#ea580c",
  slate: "#94a3b8",
};

/** "18–19 Dec", "30 Nov – 2 Dec" or "12 Dec". */
export function claimDates(start: string | null, end: string | null): string {
  if (!start || !end) return "No lines yet";
  const from = parseISO(start);
  const to = parseISO(end);
  if (start === end) return format(to, "d MMM");
  return format(from, "MMM yyyy") === format(to, "MMM yyyy")
    ? `${format(from, "d")}–${format(to, "d MMM")}`
    : `${format(from, "d MMM")} – ${format(to, "d MMM")}`;
}

export const receiptUrl = (id: string): string => `/api/expense-receipts/${id}`;
