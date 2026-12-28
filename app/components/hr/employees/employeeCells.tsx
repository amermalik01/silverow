// app/components/hr/employees/employeeCells.tsx
//
// Cells of the Employees table, by column key.

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import type { EmployeeDirectoryRow } from "@/types/hr/employee-directory";

import { initials, personStyle } from "../leaves/leaveUi";

const STATUS_CHIP = {
  active: {
    label: "Active",
    className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  on_leave: {
    label: "On Leave",
    className: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  inactive: {
    label: "Inactive",
    className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    dot: "bg-slate-400",
  },
  terminated: {
    label: "Terminated",
    className: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
    dot: "bg-rose-500",
  },
} as const;

export function jobStatusLabel(value: string | null): string {
  if (!value) return "—";
  if (value === "full_time") return "Full-time";
  if (value === "part_time") return "Part-time";
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatDate(value: string | null): string {
  return value ? format(parseISO(value), "dd MMM yyyy") : "—";
}

const iconLink =
  "flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-slate-800 dark:hover:text-emerald-300";

/** Empty cell, like the Prospects list. */
function Dash() {
  return <span className="text-slate-400">—</span>;
}

export function renderEmployeeCell(
  row: EmployeeDirectoryRow,
  columnKey: string,
  slug: string,
  canEdit: boolean,
): ReactNode {
  const profile = `/${slug}/hr/employees/${row.id}`;

  switch (columnKey) {
    case "employee_code":
      return (
        <Link
          href={profile}
          className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400"
        >
          {row.employee_code ?? "—"}
        </Link>
      );

    case "name":
      return (
        <Link href={profile} className="group flex min-w-0 items-center gap-2">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${personStyle(row.id).soft}`}
          >
            {initials(row.name)}
          </span>
          <span className="truncate font-medium text-slate-900 group-hover:text-emerald-700 group-hover:underline dark:text-slate-100 dark:group-hover:text-emerald-400">
            {row.name}
          </span>
        </Link>
      );

    case "job_title":
      return row.job_title ? <span className="text-black dark:text-slate-300">{row.job_title}</span> : <Dash />;

    case "department_name":
      return row.department_name ? <span className="text-slate-600 dark:text-slate-400">{row.department_name}</span> : <Dash />;

    case "city":
      return row.city ? <span className="text-slate-600 dark:text-slate-400">{row.city}</span> : <Dash />;

    case "manager_name":
      return row.manager_name ? <span className="text-black dark:text-slate-300">{row.manager_name}</span> : <Dash />;

    case "job_status":
      return row.job_status ? (
        <span className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800">
          {jobStatusLabel(row.job_status)}
        </span>
      ) : (
        "—"
      );

    case "start_date":
      return <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">{formatDate(row.start_date)}</span>;

    case "end_date":
      return <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">{formatDate(row.end_date)}</span>;

    case "status": {
      const chip = row.on_leave_today ? STATUS_CHIP.on_leave : (STATUS_CHIP[row.status] ?? STATUS_CHIP.inactive);
      return (
        <span
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${chip.className}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${chip.dot}`} />
          {chip.label}
        </span>
      );
    }

    case "actions":
      return (
        <span className="flex items-center gap-1">
          <Link href={profile} title="View" aria-label={`View ${row.name}`} className={iconLink}>
            <Icon icon="tabler:eye" className="text-base" />
          </Link>
          {canEdit && (
            <Link href={`${profile}/edit`} title="Edit" aria-label={`Edit ${row.name}`} className={iconLink}>
              <Icon icon="tabler:edit" className="text-base" />
            </Link>
          )}
        </span>
      );

    default:
      return "—";
  }
}
