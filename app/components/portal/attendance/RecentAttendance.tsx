// app/components/portal/attendance/RecentAttendance.tsx
// My latest recorded days in a table. A row opens that day, to see it in full or ask HR to fix it.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { STATE_STYLES, clock, recordState } from "@/app/components/hr/attendance/attendanceUi";
import type { AttendanceRecord } from "@/types/hr/attendance";

import { PortalCard } from "../PortalCard";

const SHORT_LIST = 6;

export default function RecentAttendance({
  records,
  onOpenDay,
  className,
}: {
  /** Newest first; undefined while loading. */
  records: AttendanceRecord[] | undefined;
  onOpenDay: (date: string) => void;
  className?: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? records : records?.slice(0, SHORT_LIST);

  return (
    <PortalCard
      icon="tabler:list"
      title="Recent Attendance"
      className={className}
      actions={
        records &&
        records.length > SHORT_LIST && (
          <button
            type="button"
            onClick={() => setShowAll((all) => !all)}
            className="text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
          >
            {showAll ? "Show less" : "View all"}
          </button>
        )
      }
    >
      {!rows ? (
        <div className="h-64 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">Nothing recorded in the last 3 months.</p>
      ) : (
        <div className={`overflow-auto ${showAll ? "max-h-[420px]" : ""}`}>
          <table className="w-full min-w-[400px] text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
              <tr>
                <th className="px-1.5 py-2.5">Date</th>
                <th className="px-1.5 py-2.5">Clock In</th>
                <th className="px-1.5 py-2.5">Clock Out</th>
                <th className="px-1.5 py-2.5">Total Hours</th>
                <th className="px-1.5 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => {
                const style = STATE_STYLES[recordState(r)];
                return (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-1.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenDay(r.attendance_date)}
                        className="font-medium text-slate-900 hover:text-emerald-700 hover:underline dark:text-slate-100"
                      >
                        {format(parseISO(r.attendance_date), "EEE, d MMM yyyy")}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2.5 tabular-nums">{clock(r.check_in)}</td>
                    <td className="whitespace-nowrap px-1.5 py-2.5 tabular-nums">{clock(r.check_out)}</td>
                    <td className="whitespace-nowrap px-1.5 py-2.5 tabular-nums">
                      {r.worked_minutes > 0 ? `${Math.floor(r.worked_minutes / 60)}h ${r.worked_minutes % 60}m` : "—"}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2.5">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${style.chip}`}>
                        <Icon icon={style.icon} />
                        {style.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </PortalCard>
  );
}
