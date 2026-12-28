// app/components/hr/leaves/leaveUi.ts

import { format, parseISO } from "date-fns";

import { describePartDay } from "@/lib/hr/leave-days";
import type { LeaveColor, LeaveRequest, LeaveSettings, LeaveStatus } from "@/types/hr/leave";

/* Static class names per colour so Tailwind keeps them in the build. */
export const COLOR_STYLES: Record<
  LeaveColor,
  { dot: string; chip: string; bar: string; soft: string; label: string }
> = {
  emerald: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
    bar: "bg-emerald-500",
    soft: "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-200 dark:border-emerald-800",
    label: "Green",
  },
  sky: {
    dot: "bg-sky-500",
    chip: "bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
    bar: "bg-sky-500",
    soft: "bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-900/40 dark:text-sky-200 dark:border-sky-800",
    label: "Blue",
  },
  amber: {
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    bar: "bg-amber-500",
    soft: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800",
    label: "Amber",
  },
  rose: {
    dot: "bg-rose-500",
    chip: "bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
    bar: "bg-rose-500",
    soft: "bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-900/40 dark:text-rose-200 dark:border-rose-800",
    label: "Red",
  },
  violet: {
    dot: "bg-violet-500",
    chip: "bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900",
    bar: "bg-violet-500",
    soft: "bg-violet-100 text-violet-900 border-violet-300 dark:bg-violet-900/40 dark:text-violet-200 dark:border-violet-800",
    label: "Purple",
  },
  teal: {
    dot: "bg-teal-500",
    chip: "bg-teal-50 text-teal-800 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-900",
    bar: "bg-teal-500",
    soft: "bg-teal-100 text-teal-900 border-teal-300 dark:bg-teal-900/40 dark:text-teal-200 dark:border-teal-800",
    label: "Teal",
  },
  orange: {
    dot: "bg-orange-500",
    chip: "bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900",
    bar: "bg-orange-500",
    soft: "bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-900/40 dark:text-orange-200 dark:border-orange-800",
    label: "Orange",
  },
  slate: {
    dot: "bg-slate-500",
    chip: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
    bar: "bg-slate-500",
    soft: "bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
    label: "Grey",
  },
};

/* Colours for telling people apart on the calendar. Static class names so Tailwind keeps them. */
const PERSON_STYLES: { dot: string; soft: string }[] = [
  { dot: "bg-sky-500", soft: "bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-900/40 dark:text-sky-200 dark:border-sky-800" },
  { dot: "bg-rose-500", soft: "bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-900/40 dark:text-rose-200 dark:border-rose-800" },
  { dot: "bg-amber-500", soft: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800" },
  { dot: "bg-violet-500", soft: "bg-violet-100 text-violet-900 border-violet-300 dark:bg-violet-900/40 dark:text-violet-200 dark:border-violet-800" },
  { dot: "bg-emerald-500", soft: "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-200 dark:border-emerald-800" },
  { dot: "bg-orange-500", soft: "bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-900/40 dark:text-orange-200 dark:border-orange-800" },
  { dot: "bg-indigo-500", soft: "bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-900/40 dark:text-indigo-200 dark:border-indigo-800" },
  { dot: "bg-teal-500", soft: "bg-teal-100 text-teal-900 border-teal-300 dark:bg-teal-900/40 dark:text-teal-200 dark:border-teal-800" },
  { dot: "bg-fuchsia-500", soft: "bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300 dark:bg-fuchsia-900/40 dark:text-fuchsia-200 dark:border-fuchsia-800" },
  { dot: "bg-lime-500", soft: "bg-lime-100 text-lime-900 border-lime-300 dark:bg-lime-900/40 dark:text-lime-200 dark:border-lime-800" },
  { dot: "bg-cyan-500", soft: "bg-cyan-100 text-cyan-900 border-cyan-300 dark:bg-cyan-900/40 dark:text-cyan-200 dark:border-cyan-800" },
  { dot: "bg-pink-500", soft: "bg-pink-100 text-pink-900 border-pink-300 dark:bg-pink-900/40 dark:text-pink-200 dark:border-pink-800" },
];

/** The same colour for a person every time, wherever they appear. */
export function personStyle(employeeId: string): { dot: string; soft: string } {
  let hash = 0;
  for (let i = 0; i < employeeId.length; i += 1) hash = (hash * 31 + employeeId.charCodeAt(i)) >>> 0;
  return PERSON_STYLES[hash % PERSON_STYLES.length];
}

export const STATUS_STYLES: Record<LeaveStatus, { label: string; className: string; icon: string }> = {
  pending: {
    label: "Waiting for approval",
    className: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    icon: "tabler:clock-hour-4",
  },
  approved: {
    label: "Approved",
    className: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
    icon: "tabler:circle-check",
  },
  rejected: {
    label: "Rejected",
    className: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
    icon: "tabler:circle-x",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
    icon: "tabler:ban",
  },
};

export const cardClass =
  "rounded-xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800/90 dark:bg-[#11161D]";

export const selectClass =
  "h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

export const inputClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

export const primaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500";

export const secondaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/** "Mon 14 Dec" or "Mon 14 – Fri 18 Dec 2026". */
export function formatLeaveRange(start: string, end: string, withYear = true): string {
  const s = parseISO(start);
  const e = parseISO(end);
  const yearSuffix = withYear ? ` ${format(e, "yyyy")}` : "";

  if (start === end) return `${format(s, "EEE d MMM")}${yearSuffix}`;

  if (format(s, "MMM yyyy") === format(e, "MMM yyyy")) {
    return `${format(s, "EEE d")} – ${format(e, "EEE d MMM")}${yearSuffix}`;
  }

  return `${format(s, "EEE d MMM")} – ${format(e, "EEE d MMM")}${yearSuffix}`;
}

/** "First half · 9:00 am – 1:00 pm", "Incl. 2 days off", or null for plain full days. */
export function leaveDetail(request: LeaveRequest, settings: LeaveSettings): string | null {
  const part = describePartDay(request, settings);
  if (part) return part;

  const off = request.counted_off_days.length;
  return off ? `Incl. ${off} ${off === 1 ? "day" : "days"} off` : null;
}

export async function fetchData<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json: { data?: T; error?: string } = await res.json();

  if (!res.ok || json.data === undefined) throw new Error(json.error ?? "Something went wrong");

  return json.data;
}

export async function sendJson<T>(url: string, method: "POST" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: { data?: T; error?: string } = await res.json();

  if (!res.ok) throw new Error(json.error ?? "Something went wrong");

  return json.data as T;
}

/** Icon for a kind of leave. */
export function leaveIcon(name: string): string {
  if (/sick/i.test(name)) return "lucide:cross";
  if (/unpaid/i.test(name)) return "tabler:wallet-off";
  if (/casual|compas|compen/i.test(name)) return "tabler:umbrella";
  return "tabler:calendar";
}
