// app/components/hr/attendance/AttendanceDailySummaryTab.tsx
// The month day by day: how many people were in, late, off or absent. A row opens that day.

"use client";

import { useMemo } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { isWorkingDay } from "@/lib/hr/leave-days";
import type { AttendanceMonth } from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { STATE_STYLES, dayState, daysOfMonth, duration, tallyStates } from "./attendanceUi";

type Props = {
  data: AttendanceMonth | undefined;
  /** yyyy-MM */
  month: string;
  error: string | null;
  today: string;
  workHours: LeaveSettings;
  onOpenDay: (date: string) => void;
};

export default function AttendanceDailySummaryTab({ data, month, error, today, workHours, onOpenDay }: Props) {
  /* Newest day first; days still to come are left out. */
  const days = useMemo(() => {
    if (!data || data.month !== month) return null;

    const cells = new Map(data.cells.map((c) => [`${c.employee_id}|${c.date}`, c]));
    const leaves = new Map(data.leaves.map((l) => [`${l.employee_id}|${l.date}`, l]));

    return daysOfMonth(month)
      .filter((date) => date <= today)
      .reverse()
      .map((date) => {
        const working = isWorkingDay(date, workHours);
        const states = data.employees.map((e) =>
          dayState(cells.get(`${e.id}|${date}`) ?? null, leaves.get(`${e.id}|${date}`) ?? null, working, date, today),
        );
        const worked = data.cells.reduce((sum, c) => (c.date === date ? sum + c.worked_minutes : sum), 0);
        return { date, tally: tallyStates(states), worked, off: !working && states.every((s) => s === "day_off") };
      });
  }, [data, month, today, workHours]);

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-rose-600">
        <Icon icon="tabler:alert-triangle" className="text-3xl" />
        {error}
      </div>
    );
  }

  if (!days) {
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
        ))}
      </div>
    );
  }

  if (days.length === 0) {
    return <p className="py-14 text-center text-sm text-slate-500">This month hasn&apos;t started yet.</p>;
  }

  const number = (value: number, color: string) => (
    <td className={`px-3 py-2 text-center tabular-nums ${value ? `font-semibold ${color}` : "text-slate-400"}`}>{value}</td>
  );

  return (
    <div className="overflow-x-auto p-4">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-slate-50 text-center text-xs font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <tr>
            <th className="px-3 py-2.5 text-left">Date</th>
            <th className="px-3 py-2.5">Present</th>
            <th className="px-3 py-2.5">Late</th>
            <th className="px-3 py-2.5">On Leave</th>
            <th className="px-3 py-2.5">Holiday</th>
            <th className="px-3 py-2.5">Absent</th>
            <th className="px-3 py-2.5">Not Marked</th>
            <th className="px-3 py-2.5">Hours Worked</th>
            <th className="px-3 py-2.5">Attendance Rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {days.map(({ date, tally, worked, off }) => (
            <tr key={date} className={off ? "bg-slate-50/70 dark:bg-slate-900/50" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}>
              <td className="whitespace-nowrap px-3 py-2">
                <button
                  type="button"
                  onClick={() => onOpenDay(date)}
                  title="Open this day"
                  className={`font-medium hover:text-emerald-700 hover:underline ${off ? "text-slate-500" : "text-slate-900 dark:text-slate-100"}`}
                >
                  {format(parseISO(date), "EEE d MMM yyyy")}
                </button>
                {date === today && (
                  <span className="ml-2 rounded-full bg-emerald-800 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-emerald-600">Today</span>
                )}
              </td>
              {off ? (
                <td colSpan={8} className="px-3 py-2 text-center text-xs text-slate-500">
                  Day off
                </td>
              ) : (
                <>
                  {number(tally.in, STATE_STYLES.present.mark)}
                  {number(tally.late, STATE_STYLES.late.mark)}
                  {number(tally.leave, STATE_STYLES.leave.mark)}
                  {number(tally.holiday, STATE_STYLES.holiday.mark)}
                  {number(tally.absent, STATE_STYLES.absent.mark)}
                  {number(tally.unmarked, "text-slate-700 dark:text-slate-200")}
                  <td className="whitespace-nowrap px-3 py-2 text-center tabular-nums text-slate-700 dark:text-slate-300">
                    {worked ? duration(worked) : "—"}
                  </td>
                  <td className="px-3 py-2 text-center font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {tally.rate === null ? "—" : `${tally.rate}%`}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
