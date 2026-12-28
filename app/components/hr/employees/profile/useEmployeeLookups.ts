// app/components/hr/employees/profile/useEmployeeLookups.ts
//
// Choices for the employee form: departments, people to report to, and locations already in use.
// Read from the Employees directory API, so they follow the user's HR scope.

"use client";

import useSWR from "swr";

import type { EmployeeDirectoryPage, EmployeeDirectorySummary } from "@/types/hr/employee-directory";

import { fetchData } from "../../leaves/leaveUi";
import type { EmployeeLookups } from "./EmployeeFormSections";

const MANAGERS_URL = "/api/hr/employees/directory?status=active&sort=name&dir=asc&page=1&pageSize=100";

export function useEmployeeLookups(): EmployeeLookups {
  const { data: summary } = useSWR<EmployeeDirectorySummary>(
    "/api/hr/employees/directory/summary",
    fetchData,
    { revalidateOnFocus: false },
  );
  const { data: people } = useSWR<EmployeeDirectoryPage>(MANAGERS_URL, fetchData, { revalidateOnFocus: false });

  return {
    departments: (summary?.options.departments ?? []).map((d) => ({ value: d.id, label: d.name })),
    managers: (people?.rows ?? []).map((p) => ({
      value: p.id,
      label: p.job_title ? `${p.name} · ${p.job_title}` : p.name,
    })),
    locations: summary?.options.cities ?? [],
  };
}
