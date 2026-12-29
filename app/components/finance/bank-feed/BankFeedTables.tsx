// app/components/finance/bank-feed/BankFeedTables.tsx
// The Bank Feed tables in the shared DataTable: bank lines, statement imports, reconciliations, accounts.

"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import { createColumnsConfigApi } from "@/app/components/DataTable/columnsConfigApi";
import { DataTable } from "@/app/components/DataTable/DataTable";
import {
  ACCOUNT_TYPE_OPTIONS,
  ACTIVE_OPTIONS,
  LINE_STATUS_OPTIONS,
  RECONCILIATION_STATUS_OPTIONS,
} from "@/lib/constants/table-configs/bank-feed";
import type {
  FeedAccount,
  FeedAccountPage,
  ImportPage,
  LinePage,
  Reconciliation,
  ReconciliationPage,
  StatementImport,
  StatementLine,
} from "@/types/finance/bank-feed";
import type { FetchParams, FetchResponse, FilterValue } from "@/types/table";

import { BANK_FEED_API, ErrorNote, LineStatusChip, RecStatusChip, fetchData, iconLink, money, shortDate, tableQuery } from "./bankFeedUi";

const dash = <span className="text-slate-400">—</span>;
const text = (v: string | null | undefined, cls = "text-slate-700 dark:text-slate-300") => (v ? <span className={cls}>{v}</span> : dash);
const num = (v: number | null | undefined, currency: string, cls = "tabular-nums text-slate-800 dark:text-slate-200") =>
  v === null || v === undefined ? dash : <span className={`whitespace-nowrap ${cls}`}>{money(v, currency)}</span>;

function useFetcher<T>(url: string, extra: Record<string, string | undefined>, refreshKey: number, onTotal?: (n: number) => void) {
  const [error, setError] = useState("");
  const key = JSON.stringify(extra);
  const fetchRows = useCallback(
    async (params: FetchParams): Promise<FetchResponse<T>> => {
      const q = tableQuery(params, JSON.parse(key) as Record<string, string | undefined>);
      try {
        const page = await fetchData<{ rows: T[]; total: number }>(`${url}?${q}&v=${refreshKey}`);
        setError("");
        onTotal?.(page.total);
        return { data: page.rows, totalRecords: page.total };
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the table");
        throw err;
      }
    },
    [url, key, refreshKey, onTotal],
  );
  return { fetchRows, error };
}

type TableProps = {
  slug: string;
  filters?: FilterValue;
  onFiltersChange?: (f: FilterValue) => void;
  refreshKey?: number;
  onTotal?: (n: number) => void;
};

function Frame({ error, children }: { error: string; children: ReactNode }) {
  return (
    <div>
      {error && (
        <div className="m-3">
          <ErrorNote message={error} />
        </div>
      )}
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ bank lines */

export function LineTable({
  slug,
  accountId,
  importId,
  status,
  filters,
  onFiltersChange,
  refreshKey = 0,
  onTotal,
}: TableProps & { accountId?: string; importId?: string; status?: string }) {
  const { fetchRows, error } = useFetcher<StatementLine>(
    `${BANK_FEED_API}/lines`,
    { account_id: accountId, import_id: importId, status },
    refreshKey,
    onTotal,
  );
  const columnsConfigApi = useMemo(() => createColumnsConfigApi({ status: LINE_STATUS_OPTIONS }), []);
  const renderCell = (l: StatementLine, key: string): ReactNode => {
    const href = `/${slug}/finance/bank-feed/transactions/${l.id}`;
    switch (key) {
      case "txn_date":
        return <span className="whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">{shortDate(l.txn_date)}</span>;
      case "account_name":
        return text(l.account_name);
      case "description":
        return (
          <Link href={href} className="line-clamp-2 font-medium text-slate-900 hover:text-emerald-800 hover:underline dark:text-slate-100" title={l.description}>
            {l.description || "(no description)"}
          </Link>
        );
      case "reference":
        return text(l.reference, "font-mono text-xs text-slate-600 dark:text-slate-400");
      case "counterparty":
        return text(l.counterparty);
      case "money_in":
        return l.amount > 0 ? num(l.amount, l.currency, "font-semibold tabular-nums text-emerald-700 dark:text-emerald-400") : dash;
      case "money_out":
        return l.amount < 0 ? num(-l.amount, l.currency, "font-semibold tabular-nums text-slate-900 dark:text-slate-100") : dash;
      case "balance":
        return num(l.balance, l.currency, "tabular-nums text-slate-500");
      case "status":
        return (
          <span className="flex items-center gap-1.5" title={l.ignore_reason ?? (l.rec_no ? `Reconciled in ${l.rec_no}` : undefined)}>
            <LineStatusChip status={l.status} />
            {l.match_count > 1 && <span className="text-[11px] text-slate-500">×{l.match_count}</span>}
          </span>
        );
      case "import_no":
        return (
          <Link href={`/${slug}/finance/bank-feed/imports/${l.import_id}`} className="font-mono text-xs text-emerald-800 hover:underline dark:text-emerald-400">
            {l.import_no}
          </Link>
        );
      case "actions":
        return (
          <span className="flex items-center gap-1">
            <Link href={href} title={l.status === "unmatched" ? "Match or create an entry" : "Open"} className={iconLink}>
              <Icon icon={l.status === "unmatched" ? "tabler:link" : "tabler:eye"} className="text-base" />
            </Link>
          </span>
        );
      default:
        return dash;
    }
  };
  return (
    <Frame error={error}>
      <DataTable<StatementLine>
        moduleKey="bank_feed_lines"
        fetchApi={fetchRows}
        columnsConfigApi={columnsConfigApi}
        renderRowCell={renderCell}
        showStatusToggle={false}
        filters={filters}
        onFiltersChange={onFiltersChange}
        rowKey="id"
      />
    </Frame>
  );
}

/* ------------------------------------------------------------------ imports */

export function ImportTable({ slug, accountId, filters, onFiltersChange, refreshKey = 0, onTotal }: TableProps & { accountId?: string }) {
  const { fetchRows, error } = useFetcher<StatementImport>(`${BANK_FEED_API}/imports`, { account_id: accountId }, refreshKey, onTotal);
  const columnsConfigApi = useMemo(() => createColumnsConfigApi({}), []);
  const renderCell = (i: StatementImport, key: string): ReactNode => {
    const href = `/${slug}/finance/bank-feed/imports/${i.id}`;
    switch (key) {
      case "import_no":
        return (
          <Link href={href} className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
            {i.import_no}
          </Link>
        );
      case "account_name":
        return text(i.account_name, "font-medium text-slate-800 dark:text-slate-200");
      case "file_name":
        return (
          <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300" title={i.file_name}>
            <Icon icon={/\.xls/i.test(i.file_name) ? "tabler:file-spreadsheet" : "tabler:file-type-csv"} className="shrink-0 text-emerald-600" />
            <span className="truncate">{i.file_name}</span>
          </span>
        );
      case "statement_from":
        return <span className="whitespace-nowrap tabular-nums">{shortDate(i.statement_from)}</span>;
      case "statement_to":
        return <span className="whitespace-nowrap tabular-nums">{shortDate(i.statement_to)}</span>;
      case "line_count":
        return <span className="tabular-nums">{i.line_count}</span>;
      case "duplicate_count":
        return <span className="tabular-nums text-slate-500">{i.duplicate_count}</span>;
      case "matched_count":
        return (
          <span className="tabular-nums">
            {i.matched_count}
            <span className="text-slate-400"> / {i.line_count}</span>
          </span>
        );
      case "total_in":
        return num(i.total_in, i.currency, "tabular-nums text-emerald-700 dark:text-emerald-400");
      case "total_out":
        return num(i.total_out, i.currency);
      case "closing_balance":
        return num(i.closing_balance, i.currency);
      case "created_at":
        return <span className="whitespace-nowrap tabular-nums text-slate-600">{shortDate(i.created_at.slice(0, 10))}</span>;
      case "created_by_name":
        return text(i.created_by_name);
      case "actions":
        return (
          <Link href={href} title="Open" className={iconLink}>
            <Icon icon="tabler:eye" className="text-base" />
          </Link>
        );
      default:
        return dash;
    }
  };
  return (
    <Frame error={error}>
      <DataTable<StatementImport>
        moduleKey="bank_feed_imports"
        fetchApi={fetchRows}
        columnsConfigApi={columnsConfigApi}
        renderRowCell={renderCell}
        showStatusToggle={false}
        filters={filters}
        onFiltersChange={onFiltersChange}
        rowKey="id"
      />
    </Frame>
  );
}

/* ------------------------------------------------------------------ reconciliations */

export function ReconciliationTable({ slug, accountId, filters, onFiltersChange, refreshKey = 0, onTotal }: TableProps & { accountId?: string }) {
  const { fetchRows, error } = useFetcher<Reconciliation>(`${BANK_FEED_API}/reconciliations`, { account_id: accountId }, refreshKey, onTotal);
  const columnsConfigApi = useMemo(() => createColumnsConfigApi({ status: RECONCILIATION_STATUS_OPTIONS }), []);
  const renderCell = (r: Reconciliation, key: string): ReactNode => {
    const href = `/${slug}/finance/bank-feed/reconciliations/${r.id}`;
    switch (key) {
      case "rec_no":
        return (
          <Link href={href} className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
            {r.rec_no}
          </Link>
        );
      case "account_name":
        return text(r.account_name, "font-medium text-slate-800 dark:text-slate-200");
      case "statement_date":
        return <span className="whitespace-nowrap tabular-nums">{shortDate(r.statement_date)}</span>;
      case "opening_balance":
        return num(r.opening_balance, r.currency);
      case "cleared_total":
        return num(r.cleared_total, r.currency);
      case "closing_balance":
        return num(r.closing_balance, r.currency, "font-semibold tabular-nums text-slate-900 dark:text-slate-100");
      case "difference":
        return Math.abs(r.difference) < 0.005 ? (
          <span className="flex items-center gap-1 text-emerald-700">
            <Icon icon="tabler:circle-check" /> Nil
          </span>
        ) : (
          num(r.difference, r.currency, "font-semibold tabular-nums text-rose-700")
        );
      case "item_count":
        return <span className="tabular-nums">{r.item_count}</span>;
      case "status":
        return <RecStatusChip status={r.status} />;
      case "finalised_at":
        return r.finalised_at ? <span className="whitespace-nowrap tabular-nums text-slate-600">{shortDate(r.finalised_at.slice(0, 10))}</span> : dash;
      case "actions":
        return (
          <Link href={href} title="Open" className={iconLink}>
            <Icon icon="tabler:eye" className="text-base" />
          </Link>
        );
      default:
        return dash;
    }
  };
  return (
    <Frame error={error}>
      <DataTable<Reconciliation>
        moduleKey="bank_feed_reconciliations"
        fetchApi={fetchRows}
        columnsConfigApi={columnsConfigApi}
        renderRowCell={renderCell}
        showStatusToggle={false}
        filters={filters}
        onFiltersChange={onFiltersChange}
        rowKey="id"
      />
    </Frame>
  );
}

/* ------------------------------------------------------------------ accounts */

export function AccountTable({ slug, filters, onFiltersChange, refreshKey = 0, onTotal }: TableProps) {
  const { fetchRows, error } = useFetcher<FeedAccount>(`${BANK_FEED_API}/accounts`, {}, refreshKey, onTotal);
  const columnsConfigApi = useMemo(() => createColumnsConfigApi({ account_type: ACCOUNT_TYPE_OPTIONS, is_active: ACTIVE_OPTIONS }), []);
  const renderCell = (a: FeedAccount, key: string): ReactNode => {
    const href = `/${slug}/finance/bank-feed/accounts/${a.id}`;
    switch (key) {
      case "name":
        return (
          <Link href={href} className="flex items-center gap-2 font-semibold text-slate-900 hover:text-emerald-800 hover:underline dark:text-slate-100">
            <Icon icon={a.account_type === "credit_card" ? "tabler:credit-card" : "tabler:building-bank"} className="shrink-0 text-emerald-600" />
            {a.name}
          </Link>
        );
      case "account_type":
        return text(a.account_type === "credit_card" ? "Credit card" : "Bank account");
      case "gl_account":
        return text(a.gl_account_label);
      case "bank_name":
        return text(a.bank_name);
      case "account_mask":
        return text(a.account_mask, "font-mono text-xs");
      case "currency":
        return text(a.currency);
      case "ledger_balance":
        return num(a.ledger_balance, a.currency, "font-semibold tabular-nums text-slate-900 dark:text-slate-100");
      case "statement_balance":
        return num(a.statement_balance, a.currency);
      case "statement_date":
        return <span className="tabular-nums">{shortDate(a.statement_date)}</span>;
      case "last_import_at":
        return <span className="tabular-nums">{shortDate(a.last_import_at?.slice(0, 10))}</span>;
      case "unmatched_count":
        return a.unmatched_count ? (
          <Link
            href={`/${slug}/finance/bank-feed/transactions?account=${a.id}`}
            className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 hover:underline dark:bg-amber-900/50 dark:text-amber-200"
          >
            {a.unmatched_count}
          </Link>
        ) : (
          <span className="text-slate-400">0</span>
        );
      case "reconciled_date":
        return <span className="tabular-nums">{shortDate(a.reconciled_date)}</span>;
      case "is_active":
        return (
          <span
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${a.is_active ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-500"}`}
          >
            {a.is_active ? "Active" : "Inactive"}
          </span>
        );
      case "actions":
        return (
          <span className="flex items-center gap-1">
            <Link href={href} title="Open" className={iconLink}>
              <Icon icon="tabler:eye" className="text-base" />
            </Link>
            <Link href={`/${slug}/finance/bank-feed/imports/new?account=${a.id}`} title="Import a statement" className={iconLink}>
              <Icon icon="tabler:upload" className="text-base" />
            </Link>
          </span>
        );
      default:
        return dash;
    }
  };
  return (
    <Frame error={error}>
      <DataTable<FeedAccount>
        moduleKey="bank_feed_accounts"
        fetchApi={fetchRows}
        columnsConfigApi={columnsConfigApi}
        renderRowCell={renderCell}
        showStatusToggle={false}
        filters={filters}
        onFiltersChange={onFiltersChange}
        rowKey="id"
      />
    </Frame>
  );
}

export const linesByStatus = (status: string): FilterValue => ({ status: { type: "select", value: status } });
export type { FeedAccountPage, ImportPage, LinePage, ReconciliationPage };
