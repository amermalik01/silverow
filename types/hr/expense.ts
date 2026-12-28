// types/hr/expense.ts

import type { LeaveColor } from "@/types/hr/leave";

export const CLAIM_STATUSES = ["draft", "pending", "approved", "rejected", "reimbursed", "cancelled"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const PAY_BY = ["bank_transfer", "payroll"] as const;
export type PayBy = (typeof PAY_BY)[number];

export const CATEGORY_KINDS = ["standard", "mileage"] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const LIMIT_PERIODS = ["day", "night", "month"] as const;
export type LimitPeriod = (typeof LIMIT_PERIODS)[number];

export interface ExpenseCategory {
  id: string;
  name: string;
  color: LeaveColor;
  kind: CategoryKind;
  mileage_rate: number | null;
  /** null = no limit. */
  limit_amount: number | null;
  limit_period: LimitPeriod;
  status: "active" | "inactive";
}

export interface ExpenseSettings {
  /** Lines over this amount need a receipt. */
  receipt_over: number;
  policy_notes: string | null;
}

export interface ExpenseReceipt {
  id: string;
  line_id: string | null;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
}

export interface ExpenseLine {
  id: string;
  expense_date: string;
  category_id: string;
  category_name: string;
  category_color: LeaveColor;
  category_kind: CategoryKind;
  merchant: string;
  details: string | null;
  nights: number | null;
  miles: number | null;
  mileage_rate: number | null;
  net: number;
  vat: number;
  total: number;
  over_limit: string | null;
}

export interface ExpenseClaim {
  id: string;
  claim_no: string;
  employee_id: string;
  employee_name: string;
  employee_code: string | null;
  department_name: string | null;
  title: string;
  purpose: string | null;
  reference: string | null;
  currency: string;
  pay_by: PayBy;
  status: ClaimStatus;
  period_start: string | null;
  period_end: string | null;
  net: number;
  vat: number;
  total: number;
  submitted_at: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  paid_on: string | null;
  paid_by_name: string | null;
  payment_reference: string | null;
  created_at: string;
  /** The category most of the claim was spent on. */
  category_name: string | null;
  category_color: LeaveColor | null;
  category_count: number;
  receipt_count: number;
  miles: number | null;
  over_limit: boolean;
}

export interface ExpenseClaimDetail extends ExpenseClaim {
  lines: ExpenseLine[];
  receipts: ExpenseReceipt[];
}

/** Columns the claim tables sort and filter by. */
export const CLAIM_COLUMNS = [
  "claim_no",
  "employee_name",
  "department_name",
  "title",
  "category_name",
  "period_end",
  "total",
  "over_limit",
  "status",
  "paid_on",
  "pay_by",
  "payment_reference",
  "paid_by_name",
] as const;

export type ClaimColumnKey = (typeof CLAIM_COLUMNS)[number];

export interface ExpenseClaimPage {
  rows: ExpenseClaim[];
  total: number;
}

export interface ExpenseEmployeeOption {
  id: string;
  name: string;
  employee_code: string | null;
  department_name: string | null;
}

export interface ExpenseOptions {
  employees: ExpenseEmployeeOption[];
  categories: ExpenseCategory[];
  settings: ExpenseSettings;
  currency: string;
  myEmployeeId: string | null;
}

export interface CountAndTotal {
  count: number;
  total: number;
}

export interface CategorySpend {
  employee_id: string;
  category_id: string;
  name: string;
  color: LeaveColor;
  total: number;
}

/** Average approved spend in a year next to the category's limit. */
export interface LimitUse {
  category_id: string;
  name: string;
  color: LeaveColor;
  kind: CategoryKind;
  mileage_rate: number | null;
  limit_amount: number | null;
  limit_period: LimitPeriod;
  /** Per day, night or month the category was used; null when nothing was spent. */
  average: number | null;
  miles: number;
}

export interface EmployeeExpenses {
  employee_id: string;
  employee_name: string;
  employee_code: string;
  department_name: string | null;
  claims: number;
  waiting: number;
  to_pay: number;
  reimbursed: number;
  /** Approved and reimbursed spending. */
  spent: number;
}

export interface ExpenseSummary {
  year: number;
  currency: string;
  waiting: CountAndTotal;
  toPay: CountAndTotal;
  /** This month when the year is the current one, else the whole year. */
  reimbursed: { total: number; month: string | null };
  reimbursedYear: number;
  spent: number;
  drafts: number;
  overLimitWaiting: number;
  trend: { thisYear: number[]; lastYear: number[] };
  byCategory: CategorySpend[];
  byEmployee: EmployeeExpenses[];
  limits: LimitUse[];
}
