"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { initials } from "@/app/components/hr/leaves/leaveUi";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ApprovalEmployeeOption } from "@/types/approvals";

type Props = {
  employees: ApprovalEmployeeOption[];
  selectedIds: string[];
  disabled?: boolean;
  onChange: (ids: string[]) => void;
};

export default function ApproverPicker({ employees, selectedIds, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const byId = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const selected = useMemo(
    () => selectedIds.map((id) => byId.get(id)).filter((e): e is ApprovalEmployeeOption => Boolean(e)),
    [selectedIds, byId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (e.employee_code ?? "").toLowerCase().includes(q) ||
        (e.department_name ?? "").toLowerCase().includes(q) ||
        (e.email ?? "").toLowerCase().includes(q),
    );
  }, [employees, search]);

  const toggle = (id: string) => {
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className={cn(
              "flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-left transition-all dark:border-slate-700 dark:bg-slate-950",
              disabled
                ? "cursor-not-allowed bg-slate-50 opacity-60 dark:bg-slate-900"
                : "hover:border-emerald-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20",
            )}
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {selected.length === 0 ? (
                <span className="text-xs text-slate-400">Select employee(s) who can approve…</span>
              ) : (
                selected.map((emp) => (
                  <span
                    key={emp.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50 py-0.5 pl-1 pr-1.5 text-[11px] font-medium text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-emerald-700 text-[9px] font-bold text-white">
                      {initials(emp.name)}
                    </span>
                    <span className="max-w-[160px] truncate">
                      {emp.name}
                      {emp.employee_code ? ` (${emp.employee_code})` : ""}
                    </span>
                    {!emp.has_login && (
                      <span
                        title="No active login linked to this employee yet"
                        className="inline-flex shrink-0"
                      >
                        <Icon icon="tabler:alert-circle" className="text-xs text-amber-600" />
                      </span>
                    )}
                    {!disabled && (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(emp.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            toggle(emp.id);
                          }
                        }}
                        className="ml-0.5 rounded p-0.5 text-emerald-700 transition-colors hover:bg-emerald-200/70 hover:text-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-900"
                        aria-label={`Remove ${emp.name}`}
                      >
                        <Icon icon="tabler:x" className="text-[11px]" />
                      </span>
                    )}
                  </span>
                ))
              )}
            </div>
            <Icon
              icon="tabler:selector"
              className="shrink-0 text-base text-slate-400"
            />
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          className="w-[340px] overflow-hidden rounded-xl border border-slate-200 bg-white p-0 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-slate-100 p-2.5 dark:border-slate-800">
            <div className="relative">
              <Icon
                icon="tabler:search"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code or department…"
                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto p-1.5">
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                No matching employees found.
              </div>
            ) : (
              filtered.map((emp) => {
                const active = selectedIds.includes(emp.id);
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => toggle(emp.id)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                      active
                        ? "bg-emerald-50 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100"
                        : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold",
                        active
                          ? "bg-emerald-700 text-white"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                      )}
                    >
                      {initials(emp.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold">{emp.name}</span>
                        {emp.employee_code && (
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {emp.employee_code}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                        <span className="truncate">{emp.department_name || emp.email || "Employee"}</span>
                        {!emp.has_login && (
                          <span className="shrink-0 rounded bg-amber-50 px-1 py-0.5 text-[9px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            No login
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                        active
                          ? "border-emerald-700 bg-emerald-700 text-white"
                          : "border-slate-300 dark:border-slate-600",
                      )}
                    >
                      {active && <Icon icon="tabler:check" className="text-[11px]" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {selectedIds.length > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
              <span className="text-[11px] font-medium text-slate-500">
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[11px] font-semibold text-rose-600 hover:text-rose-700"
              >
                Clear all
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
