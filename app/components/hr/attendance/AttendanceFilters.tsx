// app/components/hr/attendance/AttendanceFilters.tsx
// Filter bar of the Attendance Records tab. Choices take effect with "Apply Filter" (or Enter in the search box).

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import type { AttendanceDayRow } from "@/types/hr/attendance";

import { jobStatusLabel } from "../employees/employeeCells";
import { inputClass, primaryButtonClass, selectClass } from "../leaves/leaveUi";
import type { DayState } from "./attendanceUi";

export type StatusFilter = "" | "in" | "late" | "half_day" | "absent" | "leave" | "holiday" | "unmarked";

export interface AttendanceFilterValues {
  search: string;
  department: string;
  jobStatus: string;
  status: StatusFilter;
}

export const NO_FILTERS: AttendanceFilterValues = { search: "", department: "", jobStatus: "", status: "" };

const STATUS_FILTERS: { value: StatusFilter; label: string; states: DayState[] }[] = [
  { value: "in", label: "Present", states: ["present", "late", "half_day"] },
  { value: "late", label: "Late", states: ["late"] },
  { value: "half_day", label: "Half day", states: ["half_day"] },
  { value: "absent", label: "Absent", states: ["absent"] },
  { value: "leave", label: "On leave", states: ["leave", "on_leave"] },
  { value: "holiday", label: "Holiday", states: ["holiday"] },
  { value: "unmarked", label: "Not marked yet", states: ["unmarked"] },
];

export function matchesFilters(row: AttendanceDayRow, state: DayState, filters: AttendanceFilterValues): boolean {
  const term = filters.search.trim().toLowerCase();

  return (
    (!term || row.name.toLowerCase().includes(term) || (row.employee_code ?? "").toLowerCase().includes(term)) &&
    (!filters.department || row.department_name === filters.department) &&
    (!filters.jobStatus || row.job_status === filters.jobStatus) &&
    (!filters.status || Boolean(STATUS_FILTERS.find((f) => f.value === filters.status)?.states.includes(state)))
  );
}

function choices(values: (string | null)[]): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b));
}

const labelClass = "block min-w-0 space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-300";

export default function AttendanceFilters({
  rows,
  value,
  onApply,
}: {
  /** Everyone on the day, to list their departments and employment types. */
  rows: AttendanceDayRow[];
  value: AttendanceFilterValues;
  onApply: (value: AttendanceFilterValues) => void;
}) {
  const [draft, setDraft] = useState(value);

  // Changed from outside (a stat card was clicked): show it here too.
  const [lastValue, setLastValue] = useState(value);
  if (lastValue !== value) {
    setLastValue(value);
    setDraft(value);
  }

  const active = Object.values(value).some(Boolean);
  const change = (next: Partial<AttendanceFilterValues>) => setDraft((d) => ({ ...d, ...next }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onApply(draft);
      }}
      className="mb-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto]"
    >
      <div className="relative">
        <input
          type="search"
          value={draft.search}
          onChange={(e) => change({ search: e.target.value })}
          placeholder="Search employee (name / ID)..."
          aria-label="Search employee by name or ID"
          className={`${inputClass} pr-10`}
        />
        <button
          type="submit"
          aria-label="Search"
          className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Icon icon="tabler:search" className="text-lg" />
        </button>
      </div>

      <label className={labelClass}>
        Department
        <select value={draft.department} onChange={(e) => change({ department: e.target.value })} className={selectClass}>
          <option value="">All Departments</option>
          {choices(rows.map((r) => r.department_name)).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>

      <label className={labelClass}>
        Employment Type
        <select value={draft.jobStatus} onChange={(e) => change({ jobStatus: e.target.value })} className={selectClass}>
          <option value="">All Types</option>
          {choices(rows.map((r) => r.job_status)).map((j) => (
            <option key={j} value={j}>
              {jobStatusLabel(j)}
            </option>
          ))}
        </select>
      </label>

      <label className={labelClass}>
        Status
        <select
          value={draft.status}
          onChange={(e) => change({ status: STATUS_FILTERS.find((f) => f.value === e.target.value)?.value ?? "" })}
          className={selectClass}
        >
          <option value="">All Status</option>
          {STATUS_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex items-center gap-2">
        <button type="submit" className={primaryButtonClass}>
          Apply Filter
        </button>
        {active && (
          <button
            type="button"
            onClick={() => onApply(NO_FILTERS)}
            className="h-10 rounded-lg px-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Clear
          </button>
        )}
      </div>
    </form>
  );
}
