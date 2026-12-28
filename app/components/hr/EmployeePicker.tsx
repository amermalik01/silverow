// app/components/hr/EmployeePicker.tsx
//
// Search box that narrows a card to one employee, or back to "All employees".
// Used on the Leave Management page and the HR Dashboard.

"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";

import { initials } from "./leaves/leaveUi";

export interface PickableEmployee {
  employee_id: string;
  employee_name: string;
  employee_code: string;
  department_name: string | null;
}

export default function EmployeePicker({
  employees,
  value,
  onChange,
  className = "w-full sm:w-60",
}: {
  employees: PickableEmployee[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const selected = employees.find((e) => e.employee_id === value);
  const term = search.trim().toLowerCase();
  const matches = employees
    .filter((e) => `${e.employee_name} ${e.employee_code} ${e.department_name ?? ""}`.toLowerCase().includes(term))
    .slice(0, 50);

  const pick = (id: string) => {
    onChange(id);
    setSearch("");
    setOpen(false);
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        value={open ? search : (selected?.employee_name ?? "")}
        onChange={(e) => {
          setSearch(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && matches[0]) pick(matches[0].employee_id);
        }}
        placeholder="All employees"
        aria-label="Search for an employee"
        className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-600 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-300"
      />
      {value && !open && (
        <button
          type="button"
          onClick={() => pick("")}
          aria-label="Show all employees"
          className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <Icon icon="tabler:x" />
        </button>
      )}

      {open && (
        <ul className="absolute right-0 z-30 mt-1 max-h-64 w-full min-w-[240px] overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <li>
            <button
              type="button"
              onClick={() => pick("")}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/30 ${
                !value ? "font-semibold text-emerald-800 dark:text-emerald-300" : "text-slate-700 dark:text-slate-200"
              }`}
            >
              <Icon icon="tabler:users" className="text-base" />
              All employees
            </button>
          </li>
          {matches.map((e) => (
            <li key={e.employee_id}>
              <button
                type="button"
                onClick={() => pick(e.employee_id)}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/30 ${
                  e.employee_id === value ? "bg-emerald-50/70 dark:bg-emerald-950/30" : ""
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                  {initials(e.employee_name)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-800 dark:text-slate-100">{e.employee_name}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {e.employee_code}
                    {e.department_name ? ` · ${e.department_name}` : ""}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="px-3 py-2 text-center text-xs text-slate-500">No one matches “{search}”</li>}
        </ul>
      )}
    </div>
  );
}
