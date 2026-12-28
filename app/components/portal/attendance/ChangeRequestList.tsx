// app/components/portal/attendance/ChangeRequestList.tsx
// My requests to fix a day on my attendance. Used by My Attendance and My Profile.

"use client";

import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { STATUS_STYLES } from "@/app/components/hr/leaves/leaveUi";
import { describeRequest } from "@/app/components/profile/MyDayDialog";
import type { AttendanceChangeRequest } from "@/types/hr/attendance";

export default function ChangeRequestList({
  requests,
  onOpenDay,
  onWithdraw,
}: {
  requests: AttendanceChangeRequest[];
  onOpenDay: (date: string) => void;
  onWithdraw: (request: AttendanceChangeRequest) => void;
}) {
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {requests.map((q) => {
        const st = STATUS_STYLES[q.status];
        return (
          <li key={q.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
            <button type="button" onClick={() => onOpenDay(q.attendance_date)} className="min-w-0 flex-1 text-left">
              <div className="text-sm font-semibold text-slate-900 hover:underline dark:text-slate-100">
                {format(parseISO(q.attendance_date), "EEE d MMM yyyy")}
                <span className="ml-2 font-normal text-slate-500">→ {describeRequest(q)}</span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {q.request_no} · “{q.reason}”
                {q.decision_note && q.status !== "cancelled" ? ` · HR: “${q.decision_note}”` : ""}
              </div>
            </button>
            <div className="flex items-center gap-1.5">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${st.className}`}>
                <Icon icon={st.icon} className="text-sm" />
                {st.label}
              </span>
              {q.status === "pending" && (
                <button
                  type="button"
                  onClick={() => onWithdraw(q)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Icon icon="tabler:arrow-back-up" />
                  Withdraw
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
