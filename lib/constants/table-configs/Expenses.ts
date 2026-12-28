// lib/constants/table-configs/Expenses.ts
// Default columns of the expense claim tables (HR > Expenses and Employee Portal > My Expenses).
// Choices for the drop-down filters are added by the pages.

import type { ColumnConfig, DataType } from "@/types/table";

type Column = [columnKey: string, label: string, dataType: DataType, columnWidth: number, hidden?: boolean];

const toColumns = (columns: Column[]): ColumnConfig[] =>
  columns.map(([columnKey, label, dataType, columnWidth, hidden], index) => ({
    columnKey,
    label,
    dataType,
    isVisible: !hidden,
    isPinned: false,
    columnOrder: index + 1,
    columnWidth,
  }));

export const expenseClaimsConfig = toColumns([
  ["claim_no", "Claim No", "text", 72],
  ["employee_name", "Employee", "text", 148],
  ["department_name", "Department", "text", 120, true],
  ["title", "Claim", "text", 130],
  ["category_name", "Category", "select", 170],
  ["period_end", "Date", "date", 130],
  ["total", "Amount", "number", 88],
  ["over_limit", "Policy", "select", 85],
  ["status", "Status", "select", 152],
  ["actions", "Actions", "text", 193],
]);

export const expensePayoutsConfig = toColumns([
  ["claim_no", "Claim No", "text", 85],
  ["employee_name", "Employee", "text", 160],
  ["title", "Claim", "text", 190],
  ["paid_on", "Paid On", "date", 145],
  ["total", "Amount", "number", 110],
  ["pay_by", "Paid By", "select", 125],
  ["payment_reference", "Reference", "text", 135],
  ["paid_by_name", "Recorded By", "text", 130],
  ["actions", "Actions", "text", 80],
]);

export const expenseEmployeesConfig = toColumns([
  ["employee_code", "Employee ID", "text", 100],
  ["employee_name", "Employee", "text", 180],
  ["department_name", "Department", "text", 140],
  ["claims", "Claims", "number", 100],
  ["waiting", "Waiting", "number", 110],
  ["to_pay", "To Be Paid", "number", 110],
  ["reimbursed", "Reimbursed", "number", 110],
  ["spent", "Total Approved", "number", 120],
  ["actions", "Actions", "text", 80],
]);

export const myExpensesConfig = toColumns([
  ["claim_no", "Claim No", "text", 85],
  ["title", "Claim", "text", 190],
  ["category_name", "Category", "select", 175],
  ["period_end", "Date", "date", 145],
  ["total", "Amount", "number", 110],
  ["status", "Status", "select", 165],
  ["actions", "Actions", "text", 125],
]);
