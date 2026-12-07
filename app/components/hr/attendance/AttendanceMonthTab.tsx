// app/components/hr/attendance/AttendanceMonthTab.tsx

"use client";

import { useMemo } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { Hint } from "@/components/ui/hint";
import { isWorkingDay } from "@/lib/hr/leave-days";
import type { AttendanceCell, AttendanceMonth, DayLeave } from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { initials } from "../leaves/leaveUi";
import { STATE_STYLES, clock, dayState, duration, leaveLabel, type DayState } from "./attendanceUi";

type Props = {
  data: AttendanceMonth | undefined;
  loading: boolean;
  error: string | null;
  today: string;
  workHours: LeaveSettings;
  onOpenDay: (date: string) => void;
};

const TOTAL_HEADERS = [
  { label: "In", hint: "Days in (a half day counts as ½)" },
  { label: "Late", hint: "Days they came in late" },
  { label: "Absent", hint: "Days absent" },
  { label: "Leave", hint: "Days on leave" },
  { label: "Hours", hint: "Hours worked this month" },
  { label: "OT", hint: "Overtime hours this month" },
];

const LEGEND: DayState[] = ["present", "late", "half_day", "absent", "leave", "on_leave", "holiday", "unmarked"];

function daysOf(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

function cellHint(name: string, date: string, state: DayState, cell: AttendanceCell | undefined, leave: DayLeave | undefined) {
  const parts = [`${name} · ${format(parseISO(date), "EEE d MMM")}`, STATE_STYLES[state].label];
  if (cell?.check_in) parts.push(`${clock(cell.check_in)} – ${cell.check_out ? clock(cell.check_out) : "still here"}`);
  if (cell?.check_out) parts.push(`Worked ${duration(cell.worked_minutes)}`);
  if (cell && cell.late_minutes > 0) parts.push(`${duration(cell.late_minutes)} late`);
  if (cell && cell.overtime_minutes > 0) parts.push(`${duration(cell.overtime_minutes)} overtime`);
  if (leave) parts.push(leaveLabel(leave));
  return parts.join(" · ");
}

export default function AttendanceMonthTab({ data, loading, error, today, workHours, onOpenDay }: Props) {
  const days = useMemo(() => (data ? daysOf(data.month) : []), [data]);

  const cells = useMemo(() => {
    const map = new Map<string, AttendanceCell>();
    for (const c of data?.cells ?? []) map.set(`${c.employee_id}|${c.date}`, c);
    return map;
  }, [data]);

  const leaves = useMemo(() => {
    const map = new Map<string, DayLeave>();
    for (const l of data?.leaves ?? []) map.set(`${l.employee_id}|${l.date}`, l);
    return map;
  }, [data]);

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-rose-600">
        <Icon icon="tabler:alert-triangle" className="text-3xl" />
        {error}
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
        ))}
      </div>
    );
  }

  if (!data || data.employees.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-14 text-center">
        <Icon icon="tabler:users" className="text-4xl text-slate-300" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No employees to show</p>
      </div>
    );
  }

  return (
    <div className="p-4">
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-max min-w-full border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-900">
              <th className="sticky left-0 z-10 min-w-[180px] bg-slate-50 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                Person
              </th>
              {TOTAL_HEADERS.map((h, i) => (
                <th
                  key={h.label}
                  className={`whitespace-nowrap px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-slate-500 ${
                    i === TOTAL_HEADERS.length - 1 ? "border-r border-slate-200 dark:border-slate-700" : ""
                  }`}
                >
                  <Hint label={h.hint}>
                    <span className="cursor-help">{h.label}</span>
                  </Hint>
                </th>
              ))}
              {days.map((d) => {
                const off = !isWorkingDay(d, workHours);
                const isToday = d === today;
                return (
                  <th
                    key={d}
                    className={`w-7 px-0 py-1.5 text-center font-medium ${off ? "bg-slate-100 text-slate-400 dark:bg-slate-800/60" : "text-slate-600 dark:text-slate-300"}`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenDay(d)}
                      className={`mx-auto flex w-6 flex-col items-center rounded py-0.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 ${
                        isToday ? "bg-emerald-800 text-white hover:bg-emerald-900 dark:bg-emerald-600" : ""
                      }`}
                    >
                      <span className="text-[9px] uppercase leading-none opacity-70">{format(parseISO(d), "EEEEE")}</span>
                      <span className="tabular-nums leading-tight">{Number(d.slice(8))}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.employees.map((emp) => {
              const totals = { present: 0, late: 0, absent: 0, leave: 0, worked: 0, overtime: 0 };

              const row = days.map((d) => {
                const cell = cells.get(`${emp.id}|${d}`);
                const leave = leaves.get(`${emp.id}|${d}`);
                const working = isWorkingDay(d, workHours);
                const state = dayState(cell ?? null, leave ?? null, working, d, today);

                if (state === "present" || state === "late") totals.present += 1;
                if (state === "half_day") totals.present += 0.5;
                if (state === "late") totals.late += 1;
                if (state === "absent") totals.absent += 1;
                if (state === "leave" || state === "on_leave") totals.leave += 1;
                if (cell) {
                  totals.worked += cell.worked_minutes;
                  totals.overtime += cell.overtime_minutes;
                }

                return { d, state, cell, leave, working };
              });

              return (
                <tr key={emp.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="sticky left-0 z-10 bg-white px-3 py-1.5 dark:bg-[#11161D]">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                        {initials(emp.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="max-w-[140px] truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {emp.name}
                        </div>
                        {emp.employee_code && <div className="text-[10px] text-slate-500">{emp.employee_code}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 text-right font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                    {totals.present}
                  </td>
                  <td className={`px-2 text-right tabular-nums ${totals.late ? "font-semibold text-amber-700 dark:text-amber-400" : "text-slate-400"}`}>
                    {totals.late}
                  </td>
                  <td className={`px-2 text-right tabular-nums ${totals.absent ? "font-semibold text-rose-700 dark:text-rose-400" : "text-slate-400"}`}>
                    {totals.absent}
                  </td>
                  <td className={`px-2 text-right tabular-nums ${totals.leave ? "font-semibold text-sky-700 dark:text-sky-400" : "text-slate-400"}`}>
                    {totals.leave}
                  </td>
                  <td className="whitespace-nowrap px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                    {(totals.worked / 60).toFixed(1)}h
                  </td>
                  <td className={`whitespace-nowrap border-r border-slate-200 px-2 text-right tabular-nums dark:border-slate-700 ${totals.overtime ? "font-semibold text-violet-700 dark:text-violet-400" : "text-slate-400"}`}>
                    {(totals.overtime / 60).toFixed(1)}h
                  </td>
                  {row.map(({ d, state, cell, leave, working }) => (
                    <td key={d} className={`px-0 py-1 text-center ${working ? "" : "bg-slate-50 dark:bg-slate-800/40"}`}>
                      {state === "day_off" || state === "upcoming" ? (
                        <span className="mx-auto block h-6 w-6" />
                      ) : (
                        <Hint label={cellHint(emp.name, d, state, cell, leave)}>
                          <button
                            type="button"
                            onClick={() => onOpenDay(d)}
                            aria-label={`${emp.name} ${d}: ${STATE_STYLES[state].label}`}
                            className={`mx-auto flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold transition hover:scale-110 ${STATE_STYLES[state].cell}`}
                          >
                            {STATE_STYLES[state].short}
                          </button>
                        </Hint>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
        {LEGEND.map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className={`flex h-4 w-4 items-center justify-center rounded text-[8px] font-bold ${STATE_STYLES[s].cell}`}>
              {STATE_STYLES[s].short}
            </span>
            {STATE_STYLES[s].label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-4 w-4 rounded bg-slate-100 dark:bg-slate-800" />
          Day off
        </span>
        <span className="ml-auto text-slate-400">Click a day to open it.</span>
      </div>
    </div>
  );
}
