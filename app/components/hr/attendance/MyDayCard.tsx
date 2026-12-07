// app/components/hr/attendance/MyDayCard.tsx
// "My day" check-in / check-out card. Used on Attendance and on My Profile.

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { formatClock, timeToMinutes } from "@/lib/hr/leave-days";
import type { AttendanceOptions, MyAttendanceDay } from "@/types/hr/attendance";

import { cardClass, primaryButtonClass } from "../leaves/leaveUi";
import { STATE_STYLES, duration, leaveLabel } from "./attendanceUi";

export default function MyDayCard({
  me,
  options,
  onClock,
  clocking,
}: {
  me: MyAttendanceDay;
  options: AttendanceOptions;
  onClock: (action: "in" | "out") => void;
  clocking: boolean;
}) {
  const r = me.record;
  // Server "now" when the page loaded, moved on by the browser clock so the timer ticks.
  const [loadedAt] = useState(() => Date.now());
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const nowMinutes = timeToMinutes(options.now) + Math.floor((tick - loadedAt) / 60_000);
  const sinceIn = r?.check_in && !r.check_out ? Math.max(0, nowMinutes - timeToMinutes(r.check_in)) : 0;
  const first = me.name.split(/\s+/)[0];

  let title = `Good to see you, ${first}`;
  let detail = `Your day starts at ${formatClock(options.workHours.work_start)}.`;
  let action: "in" | "out" | null = "in";

  if (r?.check_in && !r.check_out) {
    title = `You're checked in, ${first}`;
    detail = `Since ${formatClock(r.check_in)} · ${duration(sinceIn)} so far${r.late_minutes ? ` · ${duration(r.late_minutes)} late` : ""}`;
    action = "out";
  } else if (r?.check_out) {
    title = `All done for today, ${first}`;
    detail = `${formatClock(r.check_in ?? "00:00")} – ${formatClock(r.check_out)} · worked ${duration(r.worked_minutes)}`;
    action = null;
  } else if (r) {
    title = `Today: ${STATE_STYLES[r.status].label}`;
    detail = "HR has already recorded your day.";
    action = null;
  } else if (me.leave && me.leave.duration_type === "full") {
    title = `Enjoy your day off, ${first}`;
    detail = `You're on ${leaveLabel(me.leave)} today.`;
    action = null;
  }

  return (
    <section className={`${cardClass} flex flex-col gap-3 overflow-hidden p-4 sm:flex-row sm:items-center`}>
      <span
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
          action === "out"
            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        }`}
      >
        <Icon icon={action === "out" ? "tabler:clock-play" : action === "in" ? "tabler:fingerprint" : "tabler:circle-check"} className="text-2xl" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</div>
        <div className="text-sm text-slate-500">{detail}</div>
      </div>
      {action && (
        <button
          type="button"
          disabled={clocking}
          onClick={() => onClock(action)}
          className={
            action === "in"
              ? `${primaryButtonClass} h-11 px-6`
              : "inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-6 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-rose-700 disabled:opacity-50"
          }
        >
          <Icon
            icon={clocking ? "tabler:loader-2" : action === "in" ? "tabler:login-2" : "tabler:logout-2"}
            className={`text-lg ${clocking ? "animate-spin" : ""}`}
          />
          {action === "in" ? "Check in" : "Check out"}
        </button>
      )}
    </section>
  );
}
