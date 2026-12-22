// app/components/setup/opening-balances/shared/ob-ui.tsx
// Look and helpers shared by the opening balance screens (same theme as the General Journal).

"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";

/* ------------------------------------------------------------------ styles */

export const card = "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
export const labelCls = "mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300";
export const inputCls =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";
export const pickerCls =
  "flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm text-slate-900 outline-none transition hover:border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";
export const btnOutline =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300";
export const btnGhost =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
export const btnPrimary =
  "inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50";
export const thCls = "px-3 py-3 text-left text-[13px] font-semibold text-white";

export function SectionIcon({ icon }: { icon: string }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
      <Icon icon={icon} className="h-5 w-5" />
    </span>
  );
}

export function StatusPill({ status, documentNo }: { status: "Open" | "Posted"; documentNo?: string | null }) {
  const posted = status === "Posted";
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        posted
          ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
          : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
      }`}
      title={posted && documentNo ? `Posted as ${documentNo}` : undefined}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${posted ? "bg-emerald-500" : "bg-amber-500"}`} />
      {posted ? "Posted" : "Open"}
      {posted && documentNo ? ` · ${documentNo}` : ""}
    </span>
  );
}

export function DrCr({ value }: { value: number }) {
  if (!value) return <span className="text-slate-400">0.00</span>;
  return (
    <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-slate-900 dark:text-white">
      {fmt2(Math.abs(value))}
      <span className={`text-[10px] font-bold ${value > 0 ? "text-emerald-700" : "text-amber-700"}`}>{value > 0 ? "Dr" : "Cr"}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ numbers & dates */

export const toNum = (v: string | number | null | undefined) => {
  const x = typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(x) ? x : 0;
};
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const fmt2 = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtQty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 4 });
export const amountText = (n: number) => (n ? String(round2(n)) : "");
/** "1,234.00 Dr" / "56.00 Cr" for KPI cards. */
export const drCrText = (n: number) => (Math.abs(n) < 0.005 ? "0.00" : `${fmt2(Math.abs(n))} ${n > 0 ? "Dr" : "Cr"}`);
/** Keeps digits and one decimal point while typing. */
export const cleanDecimal = (raw: string) => raw.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");

export const ymdLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseYmd = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};
export const showDate = (s?: string | null) => {
  const d = parseYmd(s);
  return d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
};

let keySeq = 0;
export const newKey = () => `ob${Date.now().toString(36)}${(keySeq++).toString(36)}`;

/* ------------------------------------------------------------------ api */

export async function apiJson<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...(init.headers || {}) } : init?.headers,
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; success?: boolean };
  if (!res.ok || json.success === false) throw new Error(json.error || `Request failed (${res.status}).`);
  return json as T;
}

/* ------------------------------------------------------------------ currencies */

export type Currency = { id: string; code: string; name?: string; exchange_rate?: number | string; is_base?: boolean };

export function useCurrencies() {
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => !cancelled && setCurrencies(Array.isArray(list) ? (list as Currency[]) : []))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return useMemo(() => {
    const base = currencies.find((c) => c.is_base) ?? null;
    return {
      currencies,
      base,
      baseCode: base?.code || "",
      /** "" = base currency */
      byId: (id: string) => currencies.find((c) => c.id === id),
      byCode: (code: string) => currencies.find((c) => c.code === code),
      foreign: currencies.filter((c) => !c.is_base),
      rateOf: (id: string) => {
        const c = currencies.find((x) => x.id === id);
        return c && !c.is_base ? String(toNum(c.exchange_rate) || 1) : "1";
      },
    };
  }, [currencies]);
}

export type Currencies = ReturnType<typeof useCurrencies>;

/** Currency select: "" is the base currency. */
export function CurrencySelect({
  value,
  onChange,
  cur,
  disabled,
}: {
  value: string;
  onChange: (id: string) => void;
  cur: Currencies;
  disabled?: boolean;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={`${inputCls} px-2`} title="Currency">
      <option value="">{cur.baseCode || "Base"}</option>
      {cur.foreign.map((c) => (
        <option key={c.id} value={c.id}>
          {c.code}
        </option>
      ))}
      {value && !cur.byId(value) && <option value={value}>?</option>}
    </select>
  );
}

/** Theme date picker sized like the other inputs. */
export const datePickerCls =
  "h-10 rounded-lg border-slate-200 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

/**
 * Theme date picker for a DATE column: the value is "YYYY-MM-DD" (or "" for none), read and
 * written in local time so the day never shifts across time zones.
 */
export function DateField({
  value,
  onChange,
  disabled,
  placeholder = "Select date",
  invalid,
  minDate,
  maxDate,
}: {
  value: string;
  onChange: (ymd: string) => void;
  disabled?: boolean;
  placeholder?: string;
  invalid?: boolean;
  minDate?: string;
  maxDate?: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <DatePicker
        value={parseYmd(value)}
        onChange={(d) => onChange(d ? ymdLocal(d) : "")}
        disabled={disabled}
        placeholder={placeholder}
        minDate={parseYmd(minDate)}
        maxDate={parseYmd(maxDate)}
        className={`${datePickerCls} ${invalid ? "border-rose-400" : ""}`}
      />
      {value && !disabled && (
        <button type="button" onClick={() => onChange("")} title="Clear date" aria-label="Clear date" className="rounded p-1 text-slate-400 hover:text-rose-600">
          <Icon icon="tabler:x" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Amount / rate input that keeps what the user types. */
export function NumberInput({
  value,
  onChange,
  disabled,
  invalid,
  placeholder = "0.00",
  title,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  title?: string;
}) {
  return (
    <input
      inputMode="decimal"
      value={value}
      onChange={(e) => onChange(cleanDecimal(e.target.value))}
      disabled={disabled}
      placeholder={placeholder}
      title={title}
      className={`${inputCls} text-right tabular-nums ${invalid ? "border-rose-400" : ""}`}
    />
  );
}

/** Button that opens a lookup (account, party, item…). */
export function PickerButton({
  label,
  placeholder,
  onClick,
  disabled,
  invalid,
}: {
  label: string;
  placeholder: string;
  onClick: () => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label || undefined}
      className={`${pickerCls} ${invalid ? "border-rose-400" : "border-slate-200 dark:border-slate-700"}`}
    >
      <span className={`truncate ${label ? "" : "text-slate-400"}`}>{label || placeholder}</span>
      {!disabled && <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />}
    </button>
  );
}
