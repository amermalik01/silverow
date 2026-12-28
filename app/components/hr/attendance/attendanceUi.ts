// app/components/hr/attendance/attendanceUi.ts

import { format, parseISO } from "date-fns";

import { formatClock, formatMinutes, isWorkingDay } from "@/lib/hr/leave-days";
import type { AttendanceCell, AttendanceMonth, AttendanceRecord, AttendanceStatus, DayLeave } from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

/** What a row shows: a saved status, or what we can tell without one. */
export type DayState = AttendanceStatus | "late" | "on_leave" | "unmarked" | "day_off" | "upcoming";

/* Static class names so Tailwind keeps them in the build. */
export const STATE_STYLES: Record<
  DayState,
  { label: string; short: string; icon: string; /** Icon or number on its own. */ mark: string; chip: string; cell: string; card: string }
> = {
  present: {
    label: "Present",
    short: "P",
    icon: "tabler:circle-check",
    mark: "text-emerald-600 dark:text-emerald-400",
    chip: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
    cell: "bg-emerald-500 text-white",
    card: "border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  },
  late: {
    label: "Late",
    short: "L",
    icon: "tabler:clock-exclamation",
    mark: "text-orange-600 dark:text-orange-400",
    chip: "bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900",
    cell: "bg-orange-500 text-white",
    card: "border-orange-500 bg-orange-50 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200",
  },
  half_day: {
    label: "Half day",
    short: "½",
    icon: "tabler:circle-half-2",
    mark: "text-teal-600 dark:text-teal-400",
    chip: "bg-teal-50 text-teal-800 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-900",
    cell: "bg-teal-400 text-teal-950",
    card: "border-teal-500 bg-teal-50 text-teal-900 dark:bg-teal-950/40 dark:text-teal-200",
  },
  absent: {
    label: "Absent",
    short: "A",
    icon: "tabler:circle-x",
    mark: "text-rose-600 dark:text-rose-400",
    chip: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
    cell: "bg-rose-500 text-white",
    card: "border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200",
  },
  leave: {
    label: "On leave",
    short: "Lv",
    icon: "tabler:clock",
    mark: "text-amber-600 dark:text-amber-400",
    chip: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    cell: "bg-amber-400 text-amber-950",
    card: "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  },
  on_leave: {
    label: "On approved leave",
    short: "Lv",
    icon: "tabler:clock",
    mark: "text-amber-600 dark:text-amber-400",
    chip: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    cell: "bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
    card: "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  },
  holiday: {
    label: "Holiday",
    short: "H",
    icon: "tabler:confetti",
    mark: "text-violet-600 dark:text-violet-400",
    chip: "bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900",
    cell: "bg-violet-500 text-white",
    card: "border-violet-500 bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200",
  },
  unmarked: {
    label: "Not marked yet",
    short: "?",
    icon: "tabler:help-circle",
    mark: "text-slate-400",
    chip: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
    cell: "border border-dashed border-slate-300 bg-white text-slate-400 dark:border-slate-600 dark:bg-transparent",
    card: "border-slate-400 bg-slate-50 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  },
  day_off: {
    label: "Day off",
    short: "",
    icon: "tabler:moon",
    mark: "text-slate-400",
    chip: "bg-slate-100 text-slate-500 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
    cell: "bg-transparent",
    card: "border-slate-400 bg-slate-50 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  },
  upcoming: {
    label: "Not yet",
    short: "",
    icon: "tabler:calendar",
    mark: "text-slate-300 dark:text-slate-600",
    chip: "bg-slate-50 text-slate-400 ring-slate-200 dark:bg-slate-900 dark:text-slate-500 dark:ring-slate-800",
    cell: "bg-transparent",
    card: "border-slate-300 bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300",
  },
};

/** Statuses someone can pick when marking a day, in the order they're shown. */
export const STATUS_CHOICES: { value: AttendanceStatus; label: string; help: string; icon: string }[] = [
  { value: "present", label: "Present", help: "Came in for the day", icon: "tabler:circle-check" },
  { value: "half_day", label: "Half day", help: "Worked part of the day", icon: "tabler:circle-half-2" },
  { value: "absent", label: "Absent", help: "Didn't come in", icon: "tabler:circle-x" },
  { value: "leave", label: "On leave", help: "Off on leave", icon: "tabler:clock" },
  { value: "holiday", label: "Holiday", help: "Public or company holiday", icon: "tabler:confetti" },
];

/** A saved record's state (present + late shows as "Late"). */
export function recordState(record: Pick<AttendanceRecord, "status" | "late_minutes">): DayState {
  return record.status === "present" && record.late_minutes > 0 ? "late" : record.status;
}

/** What a day looks like for one person. */
export function dayState(
  record: Pick<AttendanceRecord, "status" | "late_minutes"> | null,
  leave: DayLeave | null,
  workingDay: boolean,
  date: string,
  today: string,
): DayState {
  if (record) return recordState(record);
  if (leave && leave.duration_type === "full") return "on_leave";
  if (date > today) return "upcoming";
  if (!workingDay) return "day_off";
  return "unmarked";
}

/** Share of the recorded days people came in (a half day counts as half), in %; null when nothing is recorded. */
export function attendanceRate(present: number, halfDays: number, absent: number): number | null {
  const counted = present + halfDays + absent;
  return counted ? Math.round(((present + halfDays * 0.5) / counted) * 1000) / 10 : null;
}

/** How many people (or days) are in each state. "in" covers present, late and half days. */
export function tallyStates(states: DayState[]) {
  const count = (...match: DayState[]) => states.filter((s) => match.includes(s)).length;
  const present = count("present", "late");
  const halfDays = count("half_day");
  const absent = count("absent");

  return {
    in: present + halfDays,
    late: count("late"),
    leave: count("leave", "on_leave"),
    holiday: count("holiday"),
    absent,
    unmarked: count("unmarked"),
    rate: attendanceRate(present, halfDays, absent),
  };
}

/** Every date of a month (yyyy-MM). */
export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  return Array.from(
    { length: new Date(Date.UTC(y, m, 0)).getUTCDate() },
    (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
  );
}

export type MonthDay = { date: string; cell: AttendanceCell | null; state: DayState };

/** Every day of one person's month and how it went. */
export function monthDays(month: AttendanceMonth, workHours: LeaveSettings, today: string): MonthDay[] {
  return daysOfMonth(month.month).map((date) => {
    const cell = month.cells.find((c) => c.date === date) ?? null;
    const leave = month.leaves.find((l) => l.date === date) ?? null;
    return { date, cell, state: dayState(cell, leave, isWorkingDay(date, workHours), date, today) };
  });
}

export function clock(time: string | null): string {
  return time ? formatClock(time) : "—";
}

export function duration(minutes: number): string {
  return formatMinutes(minutes);
}

export function longDate(date: string): string {
  return format(parseISO(date), "EEEE d MMMM yyyy");
}

export function shiftDate(date: string, days: number): string {
  const d = parseISO(date);
  d.setDate(d.getDate() + days);
  return format(d, "yyyy-MM-dd");
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return format(d, "yyyy-MM");
}

/** "Annual Leave · first half" etc. */
export function leaveLabel(leave: DayLeave): string {
  if (leave.duration_type === "first_half") return `${leave.leave_type_name} · first half`;
  if (leave.duration_type === "second_half") return `${leave.leave_type_name} · second half`;
  if (leave.duration_type === "hours" && leave.start_time && leave.end_time) {
    return `${leave.leave_type_name} · ${formatClock(leave.start_time)}–${formatClock(leave.end_time)}`;
  }
  return leave.leave_type_name;
}
