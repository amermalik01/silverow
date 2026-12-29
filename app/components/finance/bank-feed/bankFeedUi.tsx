// app/components/finance/bank-feed/bankFeedUi.tsx
//
// Shared look of the Bank Feed pages: the Payroll kit (record header, Items-style tabs,
// Prospects-look cards and fields) plus the bank line / entry / reconciliation chips and
// signed amounts.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { formatMoney } from "@/lib/hr/expense-policy";
import type { EntryKind, EntryStatus, FeedAccount, LineStatus, ReconciliationStatus } from "@/types/finance/bank-feed";

import { fetchData as fetchJson } from "@/app/components/hr/payroll/payrollUi";

export {
  ErrorNote,
  FigureRow,
  FormField,
  PageTitle,
  RecordHeader,
  RecordTabs,
  Section,
  SelectField,
  SwitchPill,
  WarningList,
  cardClass,
  errorText,
  fetchData,
  fieldRowClass,
  inputClass,
  labelClass,
  outlineButton,
  primaryButtonClass,
  secondaryButtonClass,
  sendJson,
  shortDate,
  solidButton,
} from "@/app/components/hr/payroll/payrollUi";

export const BANK_FEED_API = "/api/finance/bank-feed";

export const money = (amount: number | null | undefined, currency = "GBP") =>
  amount === null || amount === undefined ? "—" : formatMoney(amount, currency);

/** + money in (green), − money out. */
export function SignedAmount({ amount, currency = "GBP", className = "" }: { amount: number; currency?: string; className?: string }) {
  return (
    <span
      className={`whitespace-nowrap font-medium tabular-nums ${amount >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-slate-900 dark:text-slate-100"} ${className}`}
    >
      {amount >= 0 ? "+" : "−"}
      {formatMoney(Math.abs(amount), currency)}
    </span>
  );
}

type ChipStyle = { label: string; className: string; dot: string };

const tone = {
  amber: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
  sky: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
  violet: "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-300",
  slate: "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
  rose: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
};

export const LINE_STATUS: Record<LineStatus, ChipStyle> = {
  unmatched: { label: "To match", className: tone.amber, dot: "bg-amber-500" },
  proposed: { label: "Waiting for approval", className: tone.violet, dot: "bg-violet-500" },
  matched: { label: "Matched", className: tone.sky, dot: "bg-sky-500" },
  reconciled: { label: "Reconciled", className: tone.emerald, dot: "bg-emerald-500" },
  ignored: { label: "Ignored", className: tone.slate, dot: "bg-slate-400" },
};

export const ENTRY_STATUS: Record<EntryStatus, ChipStyle> = {
  pending: { label: "Waiting for approval", className: tone.violet, dot: "bg-violet-500" },
  approved: { label: "Approved · posted", className: tone.emerald, dot: "bg-emerald-500" },
  rejected: { label: "Rejected", className: tone.rose, dot: "bg-rose-500" },
};

export const REC_STATUS: Record<ReconciliationStatus, ChipStyle> = {
  draft: { label: "Draft", className: tone.amber, dot: "bg-amber-500" },
  finalised: { label: "Finalised", className: tone.emerald, dot: "bg-emerald-500" },
};

export const ENTRY_KIND: Record<EntryKind, { label: string; icon: string; source: string }> = {
  receipt: { label: "Receipt", icon: "tabler:arrow-down-left", source: "Customer Journal" },
  payment: { label: "Payment", icon: "tabler:arrow-up-right", source: "Supplier Journal" },
  journal: { label: "Journal", icon: "tabler:notebook", source: "General Journal" },
};

export function Chip({ style }: { style: ChipStyle }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${style.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

export const LineStatusChip = ({ status }: { status: LineStatus }) => <Chip style={LINE_STATUS[status] ?? LINE_STATUS.unmatched} />;
export const EntryStatusChip = ({ status }: { status: EntryStatus }) => <Chip style={ENTRY_STATUS[status] ?? ENTRY_STATUS.pending} />;
export const RecStatusChip = ({ status }: { status: ReconciliationStatus }) => <Chip style={REC_STATUS[status] ?? REC_STATUS.draft} />;

export const iconLink =
  "flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-slate-800 dark:hover:text-emerald-300";

/** Page heading with the module icon (same as the Payroll dashboard). */
export function ModuleHeading({ icon, title, subtitle, actions }: { icon: string; title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Icon icon={icon} className="text-[26px]" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{title}</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Underlined tabs above a table (same as the Payroll dashboard table card). */
export function TableTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: T; label: string; count?: number }[];
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 px-3 pt-2 dark:border-slate-800">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            active === t.key
              ? "border-emerald-700 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60"
          }`}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Account picker for the list pages (all accounts). */
export function AccountFilter({
  accounts,
  value,
  onChange,
  allLabel = "All accounts",
}: {
  accounts: { id: string; name: string; is_active: boolean }[];
  value: string;
  onChange: (id: string) => void;
  allLabel?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      aria-label="Account"
    >
      <option value="">{allLabel}</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
          {a.is_active ? "" : " (inactive)"}
        </option>
      ))}
    </select>
  );
}

/** Query string of a DataTable fetch (search, sort, column filters, page). */
export function tableQuery(
  params: { search?: string; page?: number; pageSize?: number; sortBy?: string; sortOrder?: string; filters?: Record<string, unknown> },
  extra: Record<string, string | undefined> = {},
): URLSearchParams {
  const q = new URLSearchParams({ search: params.search ?? "", page: String(params.page ?? 1), pageSize: String(params.pageSize ?? 25) });
  if (params.sortBy) {
    q.set("sort", params.sortBy);
    q.set("dir", params.sortOrder?.toLowerCase() === "asc" ? "asc" : "desc");
  }
  const columns = Object.fromEntries(Object.entries(params.filters ?? {}).filter(([k]) => k !== "actions"));
  q.set("columns", JSON.stringify(columns));
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return q;
}

/** Every feed account of the company (pickers and filters). */
export function useFeedAccounts() {
  const { data, error, mutate } = useSWR<FeedAccount[], Error>(`${BANK_FEED_API}/accounts?all=1`, fetchJson<FeedAccount[]>);
  return { accounts: data ?? [], loaded: data !== undefined, error, reload: mutate };
}
