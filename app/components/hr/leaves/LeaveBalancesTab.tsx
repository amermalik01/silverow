// app/components/hr/leaves/LeaveBalancesTab.tsx
// Leave left per person as a compact list that scales to hundreds of people:
// search, department filter, sorting, open a row for every leave type, and paging.

"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { Hint } from "@/components/ui/hint";
import { formatLeaveDays } from "@/lib/hr/leave-days";
import type { EmployeeLeaveBalance, LeaveBalance } from "@/types/hr/leave";

import { COLOR_STYLES, initials, inputClass, selectClass } from "./leaveUi";

type Props = {
  balances: EmployeeLeaveBalance[] | undefined;
  loading: boolean;
  year: number;
};

type SortBy = "name" | "least_left" | "most_taken";

const PAGE = 25;

const SORTS: { value: SortBy; label: string }[] = [
  { value: "name", label: "Name (A–Z)" },
  { value: "least_left", label: "Least annual leave left" },
  { value: "most_taken", label: "Most days taken" },
];

/** The balance shown on the closed row: annual leave, else the first type with a limit. */
function mainBalance(emp: EmployeeLeaveBalance): LeaveBalance | undefined {
  return emp.balances.find((b) => b.uses_entitlement) ?? emp.balances.find((b) => b.allowance !== null);
}

function totals(emp: EmployeeLeaveBalance) {
  return emp.balances.reduce(
    (sum, b) => ({ taken: sum.taken + b.taken, pending: sum.pending + b.pending }),
    { taken: 0, pending: 0 },
  );
}

function sourceLabel(b: LeaveBalance): string | null {
  if (b.allowance_source === "employee") return "From their HR record (Entitled Holidays)";
  if (b.uses_entitlement && b.allowance_source === "company") {
    return "No Entitled Holidays on their HR record, so the company default is used";
  }
  return null;
}

function UsageBar({ b, thin = false }: { b: LeaveBalance; thin?: boolean }) {
  const style = COLOR_STYLES[b.color];
  const allowance = b.allowance ?? 0;
  const takenPct = allowance ? Math.min(100, (b.taken / allowance) * 100) : 0;
  const pendingPct = allowance ? Math.min(100 - takenPct, (b.pending / allowance) * 100) : 0;

  return (
    <div className={`flex overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 ${thin ? "h-1.5" : "h-2"}`}>
      <div className={style.bar} style={{ width: `${takenPct}%` }} />
      <div className={`${style.bar} opacity-40`} style={{ width: `${pendingPct}%` }} />
    </div>
  );
}

function LeftText({ b }: { b: LeaveBalance }) {
  if (b.allowance === null) {
    return (
      <span className="text-xs text-slate-500">
        <strong className="text-sm text-slate-900 dark:text-slate-100">{formatLeaveDays(b.taken)}</strong> taken · as needed
      </span>
    );
  }

  const left = b.remaining ?? 0;

  return (
    <span className="text-xs text-slate-500">
      <strong className={`text-sm ${left <= 0 ? "text-rose-600" : "text-slate-900 dark:text-slate-100"}`}>
        {formatLeaveDays(Math.max(left, 0))}
      </strong>{" "}
      left of {b.allowance}
    </span>
  );
}

export default function LeaveBalancesTab({ balances, loading, year }: Props) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("name");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [shown, setShown] = useState(PAGE);

  const departments = useMemo(
    () =>
      [...new Set((balances ?? []).map((b) => b.department_name).filter((d): d is string => Boolean(d)))].sort(),
    [balances],
  );

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = (balances ?? []).filter(
      (b) =>
        (!department || b.department_name === department) &&
        `${b.employee_name} ${b.employee_code} ${b.department_name ?? ""}`.toLowerCase().includes(term),
    );

    const leftOf = (e: EmployeeLeaveBalance) => mainBalance(e)?.remaining ?? Number.POSITIVE_INFINITY;

    return filtered.sort((a, b) => {
      if (sortBy === "least_left") return leftOf(a) - leftOf(b) || a.employee_name.localeCompare(b.employee_name);
      if (sortBy === "most_taken") return totals(b).taken - totals(a).taken || a.employee_name.localeCompare(b.employee_name);
      return a.employee_name.localeCompare(b.employee_name);
    });
  }, [balances, search, department, sortBy]);

  const visible = list.slice(0, shown);
  const allOpen = visible.length > 0 && visible.every((e) => open.has(e.employee_id));

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () => setOpen(allOpen ? new Set() : new Set(visible.map((e) => e.employee_id)));

  // A new search or filter starts again from the first page.
  const refine = (apply: () => void) => {
    apply();
    setShown(PAGE);
  };

  return (
    <div className="p-4">
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
        How much leave each person has used and has left in <strong>{year}</strong>. Annual leave follows the{" "}
        <b>Entitled Holidays</b> on each person&apos;s HR record. Open a row to see every leave type.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => refine(() => setSearch(e.target.value))}
            placeholder="Find a person, code or department…"
            className={`${inputClass} h-9! pl-9`}
          />
        </div>
        {departments.length > 1 && (
          <select
            value={department}
            onChange={(e) => refine(() => setDepartment(e.target.value))}
            className={`${selectClass} h-9! w-auto!`}
            aria-label="Department"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        )}
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortBy)}
          className={`${selectClass} h-9! w-auto!`}
          aria-label="Sort by"
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500">
          {list.length} {list.length === 1 ? "person" : "people"}
        </span>
        {visible.length > 0 && (
          <button
            type="button"
            onClick={toggleAll}
            className="ml-auto flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
          >
            <Icon icon={allOpen ? "tabler:fold" : "tabler:fold-down"} />
            {allOpen ? "Close all" : "Open all"}
          </button>
        )}
      </div>

      {loading && !balances ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : !list.length ? (
        <p className="py-12 text-center text-sm text-slate-500">
          {balances?.length ? "Nobody matches your search." : "No employees to show."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_90px_90px_40px] gap-4 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid dark:border-slate-800 dark:bg-slate-900/60">
            <span>Person</span>
            <span>Annual leave</span>
            <span className="text-right">Taken</span>
            <span className="text-right">Waiting</span>
            <span />
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {visible.map((emp) => {
              const main = mainBalance(emp);
              const sum = totals(emp);
              const isOpen = open.has(emp.employee_id);
              const source = main ? sourceLabel(main) : null;

              return (
                <li key={emp.employee_id}>
                  <button
                    type="button"
                    onClick={() => toggle(emp.employee_id)}
                    aria-expanded={isOpen}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-left transition hover:bg-slate-50 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_90px_90px_40px] dark:hover:bg-slate-800/50 ${
                      isOpen ? "bg-slate-50/70 dark:bg-slate-800/40" : ""
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                        {initials(emp.employee_name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {emp.employee_name}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {emp.employee_code}
                          {emp.department_name ? ` · ${emp.department_name}` : ""}
                        </span>
                      </span>
                    </span>

                    <span className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">
                      {main ? (
                        <>
                          <span className="mb-1 flex items-center justify-between gap-2">
                            <LeftText b={main} />
                            {source && (
                              <Hint label={source}>
                                <span
                                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    main.allowance_source === "employee"
                                      ? "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                                      : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                  }`}
                                >
                                  <Icon icon={main.allowance_source === "employee" ? "tabler:link" : "tabler:alert-triangle"} />
                                  {main.allowance_source === "employee" ? "HR record" : "Default"}
                                </span>
                              </Hint>
                            )}
                          </span>
                          {main.allowance !== null && <UsageBar b={main} thin />}
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">Only leave taken as needed</span>
                      )}
                    </span>

                    <span className="hidden text-right text-sm text-slate-700 md:block dark:text-slate-300">
                      {sum.taken > 0 ? formatLeaveDays(sum.taken) : "—"}
                    </span>
                    <span
                      className={`hidden text-right text-sm md:block ${
                        sum.pending > 0 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-slate-400"
                      }`}
                    >
                      {sum.pending > 0 ? formatLeaveDays(sum.pending) : "—"}
                    </span>
                    <span className="col-start-2 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
                      <Icon
                        icon="tabler:chevron-down"
                        className={`text-lg text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </span>
                  </button>

                  {isOpen && (
                    <div className="grid grid-cols-1 gap-x-8 gap-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800 dark:bg-slate-900/30">
                      {emp.balances.map((b) => {
                        const note = sourceLabel(b);
                        return (
                          <div key={b.leave_type_id}>
                            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                              <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                                <span className={`h-2 w-2 rounded-full ${COLOR_STYLES[b.color].dot}`} />
                                {b.leave_type_name}
                              </span>
                              <LeftText b={b} />
                            </div>
                            {b.allowance !== null && <UsageBar b={b} />}
                            {((b.taken > 0 && b.allowance !== null) || b.pending > 0 || note) && (
                              <div className="mt-1 text-[11px] text-slate-500">
                                {b.taken > 0 && b.allowance !== null && `${formatLeaveDays(b.taken)} taken`}
                                {b.taken > 0 && b.allowance !== null && b.pending > 0 && " · "}
                                {b.pending > 0 && `${formatLeaveDays(b.pending)} waiting for approval`}
                                {note && (b.taken > 0 || b.pending > 0) && " · "}
                                {note}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {list.length > shown && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800">
              <span>
                Showing {visible.length} of {list.length}
              </span>
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
              >
                <Icon icon="tabler:chevron-down" />
                Show {Math.min(PAGE, list.length - shown)} more
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
