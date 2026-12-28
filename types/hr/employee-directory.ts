// types/hr/employee-directory.ts
// The Employees page: one row per employee in the table, plus the stats and filter choices around it.

export type EmployeeStatus = "active" | "inactive" | "terminated";

/** Columns of the Employees table (its column keys). */
export const EMPLOYEE_COLUMNS = [
  "employee_code",
  "name",
  "job_title",
  "department_name",
  "city",
  "manager_name",
  "job_status",
  "start_date",
  "end_date",
  "status",
] as const;

export type EmployeeColumnKey = (typeof EMPLOYEE_COLUMNS)[number];

/** One of the table's column filters: text to look for, or a from / to date. */
export interface EmployeeColumnFilter {
  value?: string;
  from?: string;
  to?: string;
}

export interface EmployeeDirectoryRow {
  id: string;
  employee_code: string | null;
  name: string;
  job_title: string | null;
  department_id: string | null;
  department_name: string | null;
  city: string | null;
  manager_name: string | null;
  job_status: string | null;
  start_date: string | null;
  /** Last day at the company; null while they work here. */
  end_date: string | null;
  status: EmployeeStatus;
  on_leave_today: boolean;
}

export interface EmployeeDirectoryQuery {
  search: string;
  /** The table's column filters; dates are yyyy-MM-dd, inclusive. */
  columns: Partial<Record<EmployeeColumnKey, EmployeeColumnFilter>>;
  sort: EmployeeColumnKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface EmployeeDirectoryPage {
  rows: EmployeeDirectoryRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface EmployeeDirectorySummary {
  scope: "company" | "department" | "own";
  stats: {
    total: number;
    /** Change in headcount since 1 January, in %; null when there was nobody then. */
    growthPct: number | null;
    active: number;
    onLeaveToday: number;
    departments: number;
  };
  /** Choices for the employee form and the table's Employment Type filter. */
  options: {
    departments: { id: string; name: string }[];
    cities: string[];
    jobStatuses: string[];
  };
}
