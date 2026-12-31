// app/components/reports/vat/vatUi.tsx
// Shared pieces of the VAT return dialogs: the pop-up frame, buttons, JSON calls and formats.

"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

export const VAT_API = "/api/finance/vat";

export const vBtn =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
export const vBtnPrimary =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50";
export const vInput =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-black outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
export const vLabel = "mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300";

export async function vatJson<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    cache: "no-store",
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new Error(json.error || "Something went wrong.");
  return json.data as T;
}

export const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export const fmtAmount = (v: number, cur = "GBP") => {
  const t = Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${v < -0.004 ? `(${t})` : t} ${cur}`;
};

export const fmtDay = (v: string | null | undefined) =>
  v ? new Date(`${v.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export const fmtWhen = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export function VatModal({
  open,
  title,
  icon = "tabler:receipt-tax",
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  icon?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[45] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px] sm:p-5" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#11161D] ${wide ? "max-w-5xl" : "max-w-2xl"}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-5 py-3.5 text-white">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Icon icon={icon} className="h-5 w-5" />
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-emerald-100 hover:bg-white/10">
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Note({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const cls = {
    info: "bg-sky-50 text-sky-900 dark:bg-sky-950/30 dark:text-sky-200",
    warn: "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200",
    error: "bg-rose-50 text-rose-800 dark:bg-rose-950/30 dark:text-rose-200",
    ok: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200",
  }[tone];
  const icon = { info: "tabler:info-circle", warn: "tabler:alert-triangle", error: "tabler:alert-circle", ok: "tabler:circle-check" }[tone];
  return (
    <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${cls}`}>
      <Icon icon={icon} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
