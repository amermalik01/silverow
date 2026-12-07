// lib/hr/leave-days.ts

import type { LeaveDuration, LeaveSettings } from "@/types/hr/leave";

export const DEFAULT_LEAVE_SETTINGS: LeaveSettings = {
  work_start: "09:00",
  work_end: "17:00",
  working_days: [1, 2, 3, 4, 5],
};

export const WEEKDAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 7, short: "Sun", long: "Sunday" },
] as const;

export interface LeavePeriod {
  start_date: string;
  end_date: string;
  duration_type: LeaveDuration;
  start_time: string | null;
  end_time: string | null;
  counted_off_days?: string[];
}

/** yyyy-MM-dd -> UTC date, so day counting never shifts with the time zone. */
function toUtc(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** ISO weekday of a yyyy-MM-dd date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string | Date): number {
  const day = (typeof date === "string" ? toUtc(date) : date).getUTCDay();
  return day === 0 ? 7 : day;
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function workdayMinutes(settings: LeaveSettings): number {
  return timeToMinutes(settings.work_end) - timeToMinutes(settings.work_start);
}

/** Where the first half of the working day ends and the second half starts. */
export function halfDayBreak(settings: LeaveSettings): number {
  return timeToMinutes(settings.work_start) + Math.round(workdayMinutes(settings) / 2);
}

export function isWorkingDay(date: string, settings: LeaveSettings): boolean {
  return settings.working_days.includes(isoWeekday(date));
}

/** Working days between two yyyy-MM-dd dates, both included. */
export function countWorkingDays(startDate: string, endDate: string, settings: LeaveSettings): number {
  const start = toUtc(startDate);
  const end = toUtc(endDate);
  let days = 0;

  for (const day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    if (settings.working_days.includes(isoWeekday(day))) days += 1;
  }

  return days;
}

/** Days off (non-working days) between two yyyy-MM-dd dates, both included. */
export function offDaysBetween(startDate: string, endDate: string, settings: LeaveSettings): string[] {
  const days: string[] = [];
  const end = toUtc(endDate);

  for (const day = toUtc(startDate); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    if (!settings.working_days.includes(isoWeekday(day))) days.push(day.toISOString().slice(0, 10));
  }

  return days;
}

/** Minutes of the day a part-day leave covers; null for full days. */
export function leaveWindow(period: LeavePeriod, settings: LeaveSettings): [number, number] | null {
  const start = timeToMinutes(settings.work_start);
  const end = timeToMinutes(settings.work_end);
  const middle = halfDayBreak(settings);

  switch (period.duration_type) {
    case "first_half":
      return [start, middle];
    case "second_half":
      return [middle, end];
    case "hours":
      return period.start_time && period.end_time
        ? [timeToMinutes(period.start_time), timeToMinutes(period.end_time)]
        : null;
    default:
      return null;
  }
}

/** Days (2 decimals) and minutes of work a leave takes, using the company's working hours. */
export function computeLeave(period: LeavePeriod, settings: LeaveSettings): { days: number; minutes: number } {
  if (period.end_date < period.start_date) return { days: 0, minutes: 0 };

  const workday = workdayMinutes(settings);

  if (period.duration_type === "full") {
    const offDays = new Set(offDaysBetween(period.start_date, period.end_date, settings));
    const counted = new Set((period.counted_off_days ?? []).filter((d) => offDays.has(d))).size;
    const days = countWorkingDays(period.start_date, period.end_date, settings) + counted;
    return { days, minutes: days * workday };
  }

  if (period.start_date !== period.end_date || !isWorkingDay(period.start_date, settings)) {
    return { days: 0, minutes: 0 };
  }

  if (period.duration_type !== "hours") return { days: 0.5, minutes: Math.round(workday / 2) };

  const window = leaveWindow(period, settings);
  const minutes = window ? Math.max(window[1] - window[0], 0) : 0;

  return { days: Math.round((minutes / workday) * 100) / 100, minutes };
}

export function formatLeaveDays(days: number): string {
  const value = Math.round(days * 100) / 100;
  return `${value} ${value === 1 ? "day" : "days"}`;
}

/** 90 -> "1 hr 30 min". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h ? `${h} ${h === 1 ? "hr" : "hrs"}` : "";
  const mins = m ? `${m} min` : "";
  return [hours, mins].filter(Boolean).join(" ") || "0 min";
}

/** "13:30" -> "1:30 pm". */
export function formatClock(time: string): string {
  const minutes = timeToMinutes(time);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** Times from start to end (both included) every `step` minutes, as "HH:MM". */
export function timeSlots(start: string, end: string, step = 30): string[] {
  const slots: string[] = [];
  for (let m = timeToMinutes(start); m <= timeToMinutes(end); m += step) slots.push(minutesToTime(m));
  return slots;
}

/** "First half · 9:00 am – 1:00 pm", "2 hrs · 10:00 am – 12:00 pm"; null for full days. */
export function describePartDay(period: LeavePeriod, settings: LeaveSettings): string | null {
  const window = leaveWindow(period, settings);
  if (!window) return null;

  const times = `${formatClock(minutesToTime(window[0]))} – ${formatClock(minutesToTime(window[1]))}`;

  if (period.duration_type === "first_half") return `First half · ${times}`;
  if (period.duration_type === "second_half") return `Second half · ${times}`;
  return `${formatMinutes(window[1] - window[0])} · ${times}`;
}
