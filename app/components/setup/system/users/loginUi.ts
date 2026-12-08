// app/components/setup/system/users/loginUi.ts
// Shared helpers for login (sign-in account) screens: Users & Access,
// the employee Login card and the new-employee login switch.

import type { RbacRole } from "@/types/rbac";

export const inputClass =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
export const labelClass = "mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300";
export const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
export const primaryButton =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-60";
export const secondaryButton =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-emerald-300 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
export const smallButton =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-emerald-300 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300";

/** A readable random password: 12 characters, letters + digits + one symbol. */
export function generatePassword(length = 12): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%*?";
  const all = letters + digits;
  const bytes = new Uint32Array(length);

  crypto.getRandomValues(bytes);

  const chars = Array.from(bytes, (n) => all[n % all.length]);
  chars[bytes[0] % length] = digits[bytes[1] % digits.length];
  chars[(bytes[2] + 1) % length] = symbols[bytes[3] % symbols.length];

  return chars.join("");
}

export function formatLastSignIn(value: string | null | undefined): string {
  if (!value) return "Never";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";

  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;

  return date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

export function initials(text: string): string {
  return text
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

export async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    return json.error ?? fallback;
  } catch {
    return fallback;
  }
}

/** Roles to pick from (needs hr_roles.view). Empty list when not allowed. */
export async function fetchRoles(): Promise<RbacRole[]> {
  const res = await fetch("/api/setup/roles", { cache: "no-store" });
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: RbacRole[] };
  return json.data ?? [];
}
