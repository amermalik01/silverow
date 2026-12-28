// lib/constants/table-configs/payroll.ts
// Default columns of the Payroll tables (pay runs, payroll employees, pay elements).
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

export const PAY_RUN_STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "approved", label: "Approved" },
  { value: "paid", label: "Paid" },
];

export const PAY_FREQUENCY_OPTIONS = [
  { value: "monthly", label: "Monthly" },
  { value: "weekly", label: "Weekly" },
];

export const PENSION_SCHEME_OPTIONS = [
  { value: "none", label: "No pension" },
  { value: "relief_at_source", label: "Relief at source" },
  { value: "net_pay", label: "Net pay arrangement" },
  { value: "salary_sacrifice", label: "Salary sacrifice" },
];

export const payRunsConfig = toColumns([
  ["run_no", "Run No", "text", 100],
  ["pay_frequency", "Frequency", "select", 110],
  ["period", "Period", "date", 190],
  ["pay_date", "Pay Date", "date", 120],
  ["tax_period", "Tax Period", "number", 95],
  ["employee_count", "Employees", "number", 100],
  ["total_gross", "Gross Pay", "number", 120],
  ["total_net", "Net Pay", "number", 120],
  ["total_employer_cost", "Employer Cost", "number", 130],
  ["status", "Status", "select", 120],
  ["actions", "Actions", "text", 110],
]);

export const payrollEmployeesConfig = toColumns([
  ["employee_code", "Employee ID", "text", 105],
  ["name", "Employee Name", "text", 180],
  ["department_name", "Department", "text", 130],
  ["job_title", "Job Title", "text", 150, true],
  ["pay_frequency", "Frequency", "select", 105],
  ["tax_code", "Tax Code", "text", 95],
  ["ni_category", "NI", "select", 70],
  ["pension_scheme", "Pension", "select", 150],
  ["annual_salary", "Annual Salary", "number", 125],
  ["last_net_pay", "Last Net Pay", "number", 120],
  ["ytd_gross", "Gross YTD", "number", 120],
  ["payroll_enabled", "On Payroll", "select", 105],
  ["status", "Status", "select", 110, true],
  ["actions", "Actions", "text", 90],
]);
