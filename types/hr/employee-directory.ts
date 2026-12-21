// types/hr/employee-directory.ts
// The Employees page: one row per employee in the table, plus the stats, filter choices and
// new joiners shown around it.

export type EmployeeStatus = "active" | "inactive" | "terminated";

/** Status filter: the stored statuses plus "on_leave" (active and on approved leave today). */
export type EmployeeStatusFilter = EmployeeStatus | "on_leave";

export type EmployeeSortKey = "code" | "name" | "start_date";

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
  status: EmployeeStatus;
  on_leave_today: boolean;
}

export interface EmployeeDirectoryQuery {
  search: string;
  departmentId: string;
  status: EmployeeStatusFilter | "";
  city: string;
  jobStatus: string;
  sort: EmployeeSortKey;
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

export interface EmployeeNewJoiner {
  id: string;
  name: string;
  job_title: string | null;
  start_date: string;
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
  options: {
    departments: { id: string; name: string }[];
    cities: string[];
    jobStatuses: string[];
  };
  newJoiners: EmployeeNewJoiner[];
}
