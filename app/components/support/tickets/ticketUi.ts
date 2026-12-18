// app/components/support/tickets/ticketUi.ts

import { format, parseISO } from "date-fns";

import type { TicketPriority, TicketStatus, TicketType } from "@/lib/support/ticket-options";

/* Static class names so Tailwind keeps them in the build. */

export const cardClass =
  "rounded-xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800/90 dark:bg-[#11161D]";

export const inputClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

export const selectClass =
  "h-10 w-full cursor-pointer appearance-none rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm font-medium text-slate-800 outline-none transition-colors focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

export const labelClass = "mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400";

export const primaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500";

export const secondaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

/** Green outline button, as "Connect Email" in the design. */
export const outlineButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-4 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40";

const BADGE = "inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset";

export const TYPE_BADGE: Record<TicketType, string> = {
  Warranty: `${BADGE} bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:ring-indigo-900`,
  Service: `${BADGE} bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700`,
  General: `${BADGE} bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700`,
};

export const PRIORITY_BADGE: Record<TicketPriority, string> = {
  High: `${BADGE} bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900`,
  Medium: `${BADGE} bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900`,
  Low: `${BADGE} bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900`,
};

export const STATUS_BADGE: Record<TicketStatus, string> = {
  Open: `${BADGE} bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900`,
  "In Progress": `${BADGE} bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900`,
  "Awaiting Parts": `${BADGE} bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900`,
  Waiting: `${BADGE} bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900`,
  "Waiting Return": `${BADGE} bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900`,
  Repair: `${BADGE} bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900`,
  Resolved: `${BADGE} bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-900`,
  Closed: `${BADGE} bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700`,
};

/** "15 Dec 2026, 09:17" in the viewer's time zone. */
export function formatTicketDate(iso: string): string {
  return format(parseISO(iso), "d MMM yyyy, HH:mm");
}

export async function fetchData<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json: { data?: T; error?: string } = await res.json();

  if (!res.ok || json.data === undefined) throw new Error(json.error ?? "Something went wrong");

  return json.data;
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: { data?: T; error?: string } = await res.json();

  if (!res.ok || json.data === undefined) throw new Error(json.error ?? "Something went wrong");

  return json.data;
}

export async function sendJson<T>(url: string, method: "PUT" | "PATCH", body: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: { data?: T; error?: string } = await res.json();

  if (!res.ok || json.data === undefined) throw new Error(json.error ?? "Something went wrong");

  return json.data;
}

/** Dot colour per status, for menus and the activity list. */
export const STATUS_DOT: Record<TicketStatus, string> = {
  Open: "bg-emerald-500",
  "In Progress": "bg-sky-500",
  "Awaiting Parts": "bg-violet-500",
  Waiting: "bg-amber-500",
  "Waiting Return": "bg-amber-500",
  Repair: "bg-orange-500",
  Resolved: "bg-teal-500",
  Closed: "bg-slate-400",
};

export const PRIORITY_DOT: Record<TicketPriority, string> = {
  High: "bg-rose-500",
  Medium: "bg-amber-500",
  Low: "bg-emerald-500",
};
