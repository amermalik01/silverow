// app/[slug]/finance/ChartOfAccountsList.tsx
// Chart of Accounts: one screen (no page scroll). Search, Account Type and Status filters, a
// table that scrolls inside the card with a sticky header, sortable columns, row selection for
// export, and the ledger entries of a posting account.

"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import * as XLSX from "xlsx";
import { toast } from "sonner";

import LedgerDrilldownModal from "@/app/components/finance/LedgerDrilldownModal";
import AccountFormModal from "@/app/components/finance/AccountFormModal";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

type GLAccountType = "Category" | "Sub-Category" | "Heading" | "Posting" | "End Total";

interface GLAccountNode {
  id: string;
  code: string;
  name: string;
  gl_account_type: GLAccountType;
  status?: string | null;
  category_name?: string | null;
  vat_rate_name?: string | null;
  range_start_code?: string | null;
  range_end_code?: string | null;
  display_debit: number;
  display_credit: number;
}

type TypeFilter = "ALL" | "POSTING" | "STRUCTURE" | "TOTALS";
type StatusFilter = "ALL" | "ACTIVE" | "INACTIVE";
type SortKey = "code" | "name" | "type" | "group" | "debit" | "credit";

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: "ALL", label: "All Types" },
  { value: "POSTING", label: "Posting" },
  { value: "STRUCTURE", label: "Headings" },
  { value: "TOTALS", label: "Totals" },
];

const matchesType = (type: GLAccountType, filter: TypeFilter) =>
  filter === "POSTING"
    ? type === "Posting"
    : filter === "STRUCTURE"
      ? type === "Category" || type === "Sub-Category" || type === "Heading"
      : filter === "TOTALS"
        ? type === "End Total"
        : true;

const isActive = (a: GLAccountNode) => (a.status ?? "Active").toLowerCase() === "active";

const money = (v: number) => v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Net balance: positive = debit, negative = credit. */
const netOf = (a: GLAccountNode) => Number(a.display_debit || 0) - Number(a.display_credit || 0);
const debitOf = (a: GLAccountNode) => Math.max(0, netOf(a));
const creditOf = (a: GLAccountNode) => Math.max(0, -netOf(a));
const hasBalance = (t: GLAccountType) => t === "Posting" || t === "End Total";

/* Row look per account type (hierarchy). */
const ROW_STYLE: Record<GLAccountType, string> = {
  Category: "bg-emerald-50/70 font-bold text-emerald-950 dark:bg-emerald-950/25 dark:text-emerald-100",
  "Sub-Category": "bg-slate-50/70 font-semibold text-slate-900 dark:bg-slate-900/50 dark:text-slate-100",
  Heading: "font-semibold text-slate-900 dark:text-slate-200",
  Posting: "text-slate-800 dark:text-slate-300",
  "End Total": "bg-slate-50 font-bold text-slate-900 dark:bg-slate-900/60 dark:text-slate-100",
};

const NAME_INDENT: Record<GLAccountType, string> = {
  Category: "pl-0",
  "Sub-Category": "pl-3",
  Heading: "pl-6",
  Posting: "pl-9",
  "End Total": "pl-6",
};

const TYPE_LABEL: Record<GLAccountType, string> = {
  Category: "Category",
  "Sub-Category": "Sub-Category",
  Heading: "Header",
  Posting: "Detail",
  "End Total": "Total",
};

const selectCls =
  "h-10 w-full cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-9 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
const outlineBtn =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
const iconBtn =
  "flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-400 dark:hover:bg-emerald-950/40";

export default function ChartOfAccountsList() {
  const params = useParams<{ slug?: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  const [accounts, setAccounts] = useState<GLAccountNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "code", dir: "asc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const access = useFinanceAccess("chart_of_accounts");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; code: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [accountModal, setAccountModal] = useState<{ mode: "create" } | { mode: "edit"; id: string; subtitle: string } | null>(null);
  const [ledgerFor, setLedgerFor] = useState<{ id: string; name: string; code: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/finance/accounts", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        const data = await res.json();
        if (cancelled) return;
        setAccounts(Array.isArray(data) ? data : []);
        setLoadError(null);
      })
      .catch((err) => {
        console.error("Failed to load chart of accounts.", err);
        if (!cancelled) setLoadError("Could not load the chart of accounts.");
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const reload = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const deleteAccount = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/finance/accounts/${deleteTarget.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "The account could not be deleted.");
      toast.success(`Account ${deleteTarget.code} deleted.`);
      setDeleteTarget(null);
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The account could not be deleted.");
    } finally {
      setDeleting(false);
    }
  };

  /* ---------------- filtering and sorting ---------------- */

  const rows = useMemo(() => {
    const term = search.toLowerCase().trim();
    const list = accounts.filter((a) => {
      if (!matchesType(a.gl_account_type, typeFilter)) return false;
      if (statusFilter === "ACTIVE" && !isActive(a)) return false;
      if (statusFilter === "INACTIVE" && isActive(a)) return false;
      if (!term) return true;
      return [a.code, a.name, a.category_name, a.vat_rate_name, TYPE_LABEL[a.gl_account_type]].some((v) => (v ?? "").toLowerCase().includes(term));
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    const val = (a: GLAccountNode): string | number => {
      switch (sort.key) {
        case "name":
          return a.name.toLowerCase();
        case "type":
          return TYPE_LABEL[a.gl_account_type];
        case "group":
          return (a.category_name ?? "").toLowerCase();
        case "debit":
          return hasBalance(a.gl_account_type) ? debitOf(a) : -1;
        case "credit":
          return hasBalance(a.gl_account_type) ? creditOf(a) : -1;
        default:
          return a.code;
      }
    };
    return [...list].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en-GB", { numeric: true });
      return c * dir || a.code.localeCompare(b.code, "en-GB", { numeric: true });
    });
  }, [accounts, search, typeFilter, statusFilter, sort]);

  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const a of rows) {
      if (a.gl_account_type !== "Posting") continue;
      debit += debitOf(a);
      credit += creditOf(a);
    }
    return { debit, credit };
  }, [rows]);

  const filtered = Boolean(search.trim()) || typeFilter !== "ALL" || statusFilter !== "ACTIVE";
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "debit" || key === "credit" ? "desc" : "asc" }));

  const toggleRow = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const resetFilters = () => {
    setSearch("");
    setTypeFilter("ALL");
    setStatusFilter("ACTIVE");
    setSort({ key: "code", dir: "asc" });
    setSelected(new Set());
  };

  /* ---------------- export ---------------- */

  const exportRows = (format: "xlsx" | "csv", onlySelected: boolean) => {
    const list = onlySelected ? rows.filter((r) => selected.has(r.id)) : rows;
    if (!list.length) {
      toast.info("There are no accounts to export.");
      return;
    }
    const aoa: (string | number)[][] = [
      ["Code", "Account Name", "Account Type", "Account Group", "VAT", "Totaling Range", "Debit (£)", "Credit (£)", "Status"],
      ...list.map((a) => [
        a.code,
        a.name,
        TYPE_LABEL[a.gl_account_type],
        a.category_name ?? "",
        a.vat_rate_name ?? "",
        a.range_start_code || a.range_end_code ? `${a.range_start_code ?? a.code}..${a.range_end_code ?? ""}` : "",
        hasBalance(a.gl_account_type) ? Math.round(debitOf(a) * 100) / 100 : "",
        hasBalance(a.gl_account_type) ? Math.round(creditOf(a) * 100) / 100 : "",
        isActive(a) ? "Active" : (a.status ?? "Inactive"),
      ]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 10 }, { wch: 36 }, { wch: 13 }, { wch: 24 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 10 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Chart of Accounts");
    XLSX.writeFile(wb, `Chart_of_Accounts.${format}`, { bookType: format });
  };

  /* ---------------- render ---------------- */

  const th = "whitespace-nowrap px-3 py-2.5 text-left text-[12px] font-semibold text-slate-700 dark:text-slate-300";
  const sortHead = (k: SortKey, label: string, right?: boolean) => (
    <button
      type="button"
      onClick={() => toggleSort(k)}
      className={`inline-flex items-center gap-1 hover:text-emerald-800 dark:hover:text-emerald-300 ${right ? "flex-row-reverse" : ""}`}
      title={`Sort by ${label}`}
    >
      {label}
      <Icon
        icon={sort.key === k ? (sort.dir === "asc" ? "tabler:sort-ascending" : "tabler:sort-descending") : "tabler:arrows-sort"}
        className={`h-3.5 w-3.5 ${sort.key === k ? "text-emerald-700" : "text-slate-400"}`}
      />
    </button>
  );

  return (
    // One screen: the page fills the space under the header and only the table scrolls
    <div className="space-y-5">
          <Breadcrumbs items={[{ label: `Chart of Accounts`, href: '' }]} />
    <div className="flex h-[calc(100dvh-5.5rem)] min-h-[520px] flex-col gap-3">
      {/* Header */}
      <div className="flex shrink-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:stack-2" className="h-7 w-7" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">Chart of Accounts</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Manage your general ledger accounts.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={outlineBtn} disabled={!rows.length}>
                <Icon icon="tabler:upload" className="h-4.5 w-4.5" />
                Export
                <Icon icon="tabler:chevron-down" className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs text-slate-500">{filtered ? "Shown accounts" : "All accounts"} ({rows.length})</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => exportRows("xlsx", false)}>
                <Icon icon="tabler:file-spreadsheet" className="mr-2 h-4 w-4 text-emerald-600" />
                Excel (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportRows("csv", false)}>
                <Icon icon="tabler:file-type-csv" className="mr-2 h-4 w-4 text-emerald-600" />
                CSV (.csv)
              </DropdownMenuItem>
              {selected.size > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-slate-500">Selected ({selected.size})</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => exportRows("xlsx", true)}>
                    <Icon icon="tabler:file-spreadsheet" className="mr-2 h-4 w-4 text-emerald-600" />
                    Selected to Excel
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {access.canCreate && (
            <button
              type="button"
              onClick={() => setAccountModal({ mode: "create" })}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
            >
              <Icon icon="tabler:plus" className="h-4.5 w-4.5" />
              New Account
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="grid shrink-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="relative">
          <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code, account name, group or VAT…"
            className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              title="Clear search"
            >
              <Icon icon="tabler:x" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Account Type</span>
          <span className="relative block">
            <select className={selectCls} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}>
              {TYPE_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <Icon icon="tabler:chevron-down" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          </span>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Status</span>
          <span className="relative block">
            <select className={selectCls} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="ALL">All</option>
            </select>
            <Icon icon="tabler:chevron-down" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          </span>
        </label>
        <div className="flex items-center gap-2">
          <button type="button" onClick={resetFilters} className={outlineBtn} title="Reset filters, sorting and selection">
            <Icon icon="tabler:rotate" className="h-4.5 w-4.5" />
            Reset
          </button>
          <button type="button" onClick={reload} className={`${outlineBtn} px-2.5`} title="Reload accounts">
            <Icon icon="tabler:refresh" className={`h-4.5 w-4.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Table: the only part that scrolls */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[1100px] border-collapse text-[13px]">
            <thead className="sticky top-0 z-10 bg-slate-50 shadow-[inset_0_-1px_0_rgb(226_232_240)] dark:bg-slate-900 dark:shadow-[inset_0_-1px_0_rgb(30_41_59)]">
              <tr>
                <th className={`${th} w-10 pl-4`}>
                  <input
                    type="checkbox"
                    aria-label="Select all shown accounts"
                    className="h-4 w-4 accent-emerald-700"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                  />
                </th>
                <th className={`${th} w-[90px]`}>
                  {sortHead("code", "Code")}
                </th>
                <th className={th}>
                  {sortHead("name", "Account Name")}
                </th>
                <th className={`${th} w-[120px]`}>
                  {sortHead("type", "Account Type")}
                </th>
                <th className={`${th} w-[170px]`}>
                  {sortHead("group", "Account Group")}
                </th>
                <th className={`${th} w-[110px]`}>VAT</th>
                <th className={`${th} w-[130px]`}>Totaling Range</th>
                <th className={`${th} w-[120px] text-right`}>
                  {sortHead("debit", "Debit (£)", true)}
                </th>
                <th className={`${th} w-[120px] text-right`}>
                  {sortHead("credit", "Credit (£)", true)}
                </th>
                <th className={`${th} w-[90px] text-center`}>Status</th>
                <th className={`${th} w-[84px] pr-4 text-center`}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading && accounts.length === 0 ? (
                Array.from({ length: 12 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="animate-pulse">
                    {Array.from({ length: 11 }).map((__, j) => (
                      <td key={j} className="px-3 py-3">
                        <div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={11} className="px-4 py-14 text-center">
                    <div className="flex flex-col items-center gap-2 text-sm text-rose-600">
                      <Icon icon="tabler:alert-triangle" className="h-6 w-6" />
                      {loadError}
                      <button type="button" onClick={reload} className="mt-1 rounded-lg border border-rose-200 px-3 py-1 text-xs font-semibold hover:bg-rose-50">
                        Try again
                      </button>
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-14 text-center">
                    <div className="flex flex-col items-center gap-2 text-sm text-slate-500">
                      <Icon icon="tabler:database-search" className="h-7 w-7 text-slate-300" />
                      No accounts match your search or filters.
                      {filtered && (
                        <button type="button" onClick={resetFilters} className="text-xs font-semibold text-emerald-700 hover:underline">
                          Reset filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((a) => {
                  const type = a.gl_account_type;
                  const isPosting = type === "Posting";
                  const showRange = type === "End Total" || type === "Heading" || type === "Category";
                  const d = debitOf(a);
                  const c = creditOf(a);
                  return (
                    <tr
                      key={a.id}
                      className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${ROW_STYLE[type] ?? ""} ${selected.has(a.id) ? "!bg-emerald-50 dark:!bg-emerald-950/30" : ""}`}
                    >
                      <td className="px-3 py-2 pl-4">
                        <input type="checkbox" aria-label={`Select ${a.code}`} className="h-4 w-4 accent-emerald-700" checked={selected.has(a.id)} onChange={() => toggleRow(a.id)} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">{a.code}</td>
                      <td className="max-w-0 px-3 py-2">
                        <div className={`truncate ${NAME_INDENT[type] ?? ""}`}>
                          {isPosting ? (
                            <button
                              type="button"
                              onClick={() => setLedgerFor({ id: a.id, name: a.name, code: a.code })}
                              className="truncate text-left font-medium text-emerald-800 hover:underline dark:text-emerald-400"
                              title="Open ledger entries"
                            >
                              {a.name}
                            </button>
                          ) : (
                            <span title={a.name}>{a.name}</span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-normal">{TYPE_LABEL[type] ?? type}</td>
                      <td className="max-w-0 truncate px-3 py-2 font-normal" title={a.category_name ?? ""}>
                        {a.category_name || "—"}
                      </td>
                      <td className="max-w-0 truncate px-3 py-2 font-normal text-slate-700 dark:text-slate-400">{a.vat_rate_name || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px] font-normal text-slate-700 dark:text-slate-400">
                        {showRange && (a.range_start_code || a.range_end_code) ? `${a.range_start_code || a.code}..${a.range_end_code || ""}` : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {hasBalance(type) ? (
                          isPosting && d > 0 ? (
                            <button type="button" onClick={() => setLedgerFor({ id: a.id, name: a.name, code: a.code })} className="hover:text-emerald-800 hover:underline">
                              {money(d)}
                            </button>
                          ) : (
                            money(d)
                          )
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {hasBalance(type) ? (
                          isPosting && c > 0 ? (
                            <button type="button" onClick={() => setLedgerFor({ id: a.id, name: a.name, code: a.code })} className="hover:text-emerald-800 hover:underline">
                              {money(c)}
                            </button>
                          ) : (
                            money(c)
                          )
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`inline-flex rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                            isActive(a)
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {isActive(a) ? "Active" : a.status || "Inactive"}
                        </span>
                      </td>
                      <td className="px-3 py-2 pr-4">
                        <div className="flex items-center justify-center gap-0.5">
                          {access.canEdit && (
                            <button
                              type="button"
                              title="Edit account"
                              className={iconBtn}
                              onClick={() => setAccountModal({ mode: "edit", id: a.id, subtitle: `${a.code} · ${a.name}` })}
                            >
                              <Icon icon="tabler:pencil" className="h-4 w-4" />
                            </button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button type="button" aria-label="More actions" className={iconBtn}>
                                <Icon icon="tabler:dots" className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem disabled={!isPosting} onSelect={() => setLedgerFor({ id: a.id, name: a.name, code: a.code })}>
                                <Icon icon="tabler:report-search" className="mr-2 h-4 w-4" />
                                {isPosting ? "Ledger entries" : "Ledger (posting accounts only)"}
                              </DropdownMenuItem>
                              {access.canDelete && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem className="text-rose-700" onSelect={() => setDeleteTarget({ id: a.id, code: a.code, name: a.name })}>
                                    <Icon icon="tabler:trash" className="mr-2 h-4 w-4" />
                                    Delete account
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {/* Footer: counts and totals of the posting accounts shown */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200/90 bg-slate-50/70 px-4 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          <span className="tabular-nums">
            {rows.length.toLocaleString("en-GB")} of {accounts.length.toLocaleString("en-GB")} accounts
            {selected.size > 0 && (
              <>
                {" "}
                · <strong className="text-emerald-800">{selected.size} selected</strong>{" "}
                <button type="button" className="font-semibold text-emerald-700 hover:underline" onClick={() => setSelected(new Set())}>
                  Clear
                </button>
              </>
            )}
          </span>
          <span className="flex gap-4 tabular-nums">
            <span>
              Total Debit <strong className="text-slate-900 dark:text-slate-100">£{money(totals.debit)}</strong>
            </span>
            <span>
              Total Credit <strong className="text-slate-900 dark:text-slate-100">£{money(totals.credit)}</strong>
            </span>
          </span>
        </div>
      </div>

      {accountModal && (
        <AccountFormModal
          slug={slug}
          id={accountModal.mode === "edit" ? accountModal.id : undefined}
          subtitle={accountModal.mode === "edit" ? accountModal.subtitle : undefined}
          onClose={() => setAccountModal(null)}
          onSaved={() => {
            setAccountModal(null);
            reload();
          }}
        />
      )}

      <GeneralConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Account"
        message={
          <span>
            Delete account <strong>{deleteTarget?.code} · {deleteTarget?.name}</strong>? Accounts that have sub-accounts or are used anywhere can&apos;t be
            deleted; set them to inactive instead.
          </span>
        }
        onConfirm={() => void deleteAccount()}
        onCancel={() => setDeleteTarget(null)}
        loading={deleting}
      />

      {ledgerFor && <LedgerDrilldownModal accountId={ledgerFor.id} accountName={ledgerFor.name} accountCode={ledgerFor.code} onClose={() => setLedgerFor(null)} />}
    </div>
    </div>
  );
}
