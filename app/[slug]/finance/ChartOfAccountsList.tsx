// app/[slug]/finance/ChartOfAccountsList.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";

import LedgerDrilldownModal from "@/app/components/finance/LedgerDrilldownModal";
import AccountFormModal from "@/app/components/finance/AccountFormModal";
import { useLoader } from "@/app/context/LoaderContext";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";
import { toast } from "sonner";

type GLAccountType =
  | "Category"
  | "Sub-Category"
  | "Heading"
  | "Posting"
  | "End Total";

interface GLAccountNode {
  id: string;
  code: string;
  name: string;
  gl_account_type: GLAccountType;
  category_name?: string;
  sub_category_name?: string;
  vat_rate_name?: string;
  range_start_code?: string;
  range_end_code?: string;
  display_debit: number;
  display_credit: number;
}

type TypeFilter = "ALL" | "POSTING" | "STRUCTURE" | "TOTALS";

const TYPE_FILTERS: { value: TypeFilter; label: string; icon: string }[] = [
  { value: "ALL", label: "All", icon: "tabler:list-tree" },
  { value: "POSTING", label: "Posting", icon: "tabler:file-dollar" },
  { value: "STRUCTURE", label: "Headings", icon: "tabler:heading" },
  { value: "TOTALS", label: "Totals", icon: "tabler:sum" },
];

const matchesType = (type: GLAccountType, filter: TypeFilter) => {
  switch (filter) {
    case "POSTING":
      return type === "Posting";
    case "STRUCTURE":
      return type === "Category" || type === "Sub-Category" || type === "Heading";
    case "TOTALS":
      return type === "End Total";
    default:
      return true;
  }
};

const formatAmount = (value: number) =>
  value.toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** Net balance of a row: positive = debit, negative = credit. */
const netOf = (acc: GLAccountNode) =>
  Number(acc.display_debit || 0) - Number(acc.display_credit || 0);

/* Row look per account type (hierarchy). */
const ROW_STYLE: Record<GLAccountType, string> = {
  Category:
    "bg-emerald-50/70 dark:bg-emerald-950/25 font-bold text-emerald-950 dark:text-emerald-100",
  "Sub-Category":
    "bg-slate-50/70 dark:bg-slate-900/50 font-semibold text-black dark:text-slate-100",
  Heading: "font-semibold text-black dark:text-slate-200",
  Posting: "text-black dark:text-slate-300",
  "End Total":
    "bg-slate-50 dark:bg-slate-900/60 font-bold text-black dark:text-slate-100 border-y border-slate-200 dark:border-slate-700",
};

const NAME_INDENT: Record<GLAccountType, string> = {
  Category: "pl-0",
  "Sub-Category": "pl-4",
  Heading: "pl-8",
  Posting: "pl-12",
  "End Total": "pl-8",
};

const TYPE_BADGE: Record<GLAccountType, string> = {
  Category:
    "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-300 dark:border-emerald-800",
  "Sub-Category":
    "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-900",
  Heading:
    "bg-slate-100 text-black border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  Posting:
    "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900",
  "End Total":
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900",
};

const TYPE_ICON: Record<GLAccountType, string> = {
  Category: "tabler:folder-filled",
  "Sub-Category": "tabler:folder",
  Heading: "tabler:heading",
  Posting: "tabler:point-filled",
  "End Total": "tabler:sum",
};

export default function ChartOfAccountsList() {
  const params = useParams<{ slug?: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const basePath = `/${slug}/finance/chart-of-accounts`;

  const [accounts, setAccounts] = useState<GLAccountNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [reloadKey, setReloadKey] = useState(0);
  const { show, hide } = useLoader();

  // Role permissions (Chart of Accounts): Add / Edit / Delete buttons.
  const access = useFinanceAccess("chart_of_accounts");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; code: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const deleteAccount = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/finance/accounts/${deleteTarget.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "The account could not be deleted.");
      toast.success(`Account ${deleteTarget.code} deleted.`);
      setDeleteTarget(null);
      setReloadKey((k) => k + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The account could not be deleted.");
    } finally {
      setDeleting(false);
    }
  };

  /* Create / edit account modal */
  const [accountModal, setAccountModal] = useState<
    { mode: "create" } | { mode: "edit"; id: string; subtitle: string } | null
  >(null);

  const [selectedAccount, setSelectedAccount] = useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadAccounts() {
      try {
        setLoading(true);
        setLoadError(null);
        show("Fetching Accounts...");
        const res = await fetch("/api/finance/accounts");
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        const data = await res.json();
        if (!cancelled) setAccounts(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error("Failed to load chart of accounts.", err);
        if (!cancelled) setLoadError("Could not load the chart of accounts.");
      } finally {
        if (!cancelled) setLoading(false);
        hide();
      }
    }

    loadAccounts();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  /* ---------- Summary tiles (posting accounts carry the balances) ---------- */
  const summary = useMemo(() => {
    const posting = accounts.filter((a) => a.gl_account_type === "Posting");
    let debit = 0;
    let credit = 0;
    posting.forEach((acc) => {
      const net = netOf(acc);
      if (net > 0) debit += net;
      else credit += Math.abs(net);
    });
    return {
      total: accounts.length,
      posting: posting.length,
      debit,
      credit,
    };
  }, [accounts]);

  const typeCounts = useMemo(() => {
    const counts: Record<TypeFilter, number> = {
      ALL: accounts.length,
      POSTING: 0,
      STRUCTURE: 0,
      TOTALS: 0,
    };
    accounts.forEach((acc) => {
      (["POSTING", "STRUCTURE", "TOTALS"] as TypeFilter[]).forEach((f) => {
        if (matchesType(acc.gl_account_type, f)) counts[f] += 1;
      });
    });
    return counts;
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return accounts.filter((acc) => {
      if (!matchesType(acc.gl_account_type, typeFilter)) return false;
      if (!term) return true;
      return (
        acc.code.toLowerCase().includes(term) ||
        acc.name.toLowerCase().includes(term) ||
        (acc.category_name || "").toLowerCase().includes(term)
      );
    });
  }, [accounts, searchTerm, typeFilter]);

  const openLedger = (acc: GLAccountNode) =>
    setSelectedAccount({ id: acc.id, name: acc.name, code: acc.code });

  const kpis = [
    {
      label: "Total Accounts",
      value: summary.total.toLocaleString("en-GB"),
      icon: "tabler:list-tree",
      tone: "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20",
      iconTone: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300",
    },
    {
      label: "Posting Accounts",
      value: summary.posting.toLocaleString("en-GB"),
      icon: "tabler:file-dollar",
      tone: "border-sky-200/80 bg-sky-50/40 dark:border-sky-900/60 dark:bg-sky-950/20",
      iconTone: "bg-sky-600/15 text-sky-700 dark:text-sky-300",
    },
    {
      label: "Total Debit",
      value: formatAmount(summary.debit),
      icon: "tabler:arrow-down-left",
      tone: "border-teal-200/80 bg-teal-50/40 dark:border-teal-900/60 dark:bg-teal-950/20",
      iconTone: "bg-teal-600/15 text-teal-700 dark:text-teal-300",
    },
    {
      label: "Total Credit",
      value: formatAmount(summary.credit),
      icon: "tabler:arrow-up-right",
      tone: "border-violet-200/80 bg-violet-50/40 dark:border-violet-900/60 dark:bg-violet-950/20",
      iconTone: "bg-violet-600/15 text-violet-700 dark:text-violet-300",
    },
  ];

  const thClass =
    "px-3 py-3 text-[12px] font-semibold tracking-wider text-emerald-50 border-r border-emerald-700/60 last:border-r-0";

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[{ label: "Chart of Accounts", href: basePath }, { label: "List" }]}
      />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
            Chart of Accounts
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            General ledger structure: categories, headings, posting accounts and
            totals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-black shadow-2xs transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title="Reload accounts"
          >
            <Icon
              icon="tabler:refresh"
              className={`h-4.5 w-4.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          {access.canCreate && (
          <button
            type="button"
            onClick={() => setAccountModal({ mode: "create" })}
            className="flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:plus" className="text-base" />
            New Account
          </button>
          )}
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 ${kpi.tone}`}
          >
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${kpi.iconTone}`}
            >
              <Icon icon={kpi.icon} className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[11px] text-black dark:text-slate-400">
                {kpi.label}
              </p>
              <p className="truncate text-base font-bold tabular-nums text-black dark:text-slate-100">
                {loading ? "—" : kpi.value}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Table card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-4 py-3 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-md">
            <Icon
              icon="tabler:search"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by G/L no., account name or category…"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                title="Clear search"
              >
                <Icon icon="tabler:x" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex w-fit items-center gap-1 rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
              {TYPE_FILTERS.map((f) => {
                const active = typeFilter === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setTypeFilter(f.value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-all duration-200 ${
                      active
                        ? "bg-[#d5e2d2] font-semibold text-[#36543b] shadow-sm dark:bg-[#45634a] dark:text-white"
                        : "text-[#6b806c] hover:bg-[#e1eadf] hover:text-[#36543b] dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    }`}
                  >
                    <Icon icon={f.icon} className="h-3.5 w-3.5" />
                    {f.label}
                    <span
                      className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                        active
                          ? "bg-white/70 text-[#36543b] dark:bg-white/10 dark:text-white"
                          : "bg-white/50 dark:bg-slate-700"
                      }`}
                    >
                      {typeCounts[f.value]}
                    </span>
                  </button>
                );
              })}
            </div>

            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {filteredAccounts.length} of {accounts.length} accounts
            </span>
          </div>
        </div>

        {/* Table */}
        <div className="max-h-[calc(100vh-370px)] min-h-[320px] overflow-auto">
          <table className="w-full min-w-[980px] table-fixed border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-emerald-800 dark:bg-emerald-900">
                <th className={`${thClass} w-[10%] pl-4`}>G/L No.</th>
                <th className={`${thClass} w-[27%]`}>Account Name</th>
                <th className={`${thClass} w-[13%]`}>Category</th>
                <th className={`${thClass} w-[11%]`}>Type</th>
                <th className={`${thClass} w-[8%]`}>VAT</th>
                <th className={`${thClass} w-[11%]`}>Totaling Range</th>
                <th className={`${thClass} w-[9%] text-right`}>Debit</th>
                <th className={`${thClass} w-[9%] text-right`}>Credit</th>
                <th className={`${thClass} w-[7%] text-center`}>Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading && accounts.length === 0 ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="animate-pulse">
                    {Array.from({ length: 9 }).map((__, j) => (
                      <td key={j} className="px-3 py-3">
                        <div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center gap-2 text-sm text-red-600 dark:text-red-400">
                      <Icon icon="tabler:alert-triangle" className="h-6 w-6" />
                      {loadError}
                      <button
                        type="button"
                        onClick={() => setReloadKey((k) => k + 1)}
                        className="mt-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900"
                      >
                        Try again
                      </button>
                    </div>
                  </td>
                </tr>
              ) : filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                      <Icon
                        icon="tabler:database-search"
                        className="h-7 w-7 text-slate-300 dark:text-slate-600"
                      />
                      No accounts match your search or filter.
                    </div>
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const type = acc.gl_account_type;
                  const isPosting = type === "Posting";
                  const net = netOf(acc);
                  const showRange = ["End Total", "Heading", "Category"].includes(type);

                  return (
                    <tr
                      key={acc.id}
                      className={`group transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${ROW_STYLE[type] ?? ""}`}
                    >
                      <td className="px-3 py-2.5 pl-4 font-mono font-semibold tracking-wide text-slate-900 dark:text-slate-100">
                        {acc.code}
                      </td>

                      <td className="px-3 py-2.5">
                        <div className={`flex min-w-0 items-center gap-1.5 ${NAME_INDENT[type] ?? ""}`}>
                          <Icon
                            icon={TYPE_ICON[type] ?? "tabler:point"}
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isPosting
                                ? "h-2.5 w-2.5 text-emerald-500"
                                : type === "End Total"
                                  ? "text-amber-600"
                                  : "text-emerald-700 dark:text-emerald-400"
                            }`}
                          />
                          {isPosting ? (
                            <button
                              type="button"
                              onClick={() => openLedger(acc)}
                              className="truncate text-left font-medium text-emerald-700 hover:text-emerald-900 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
                              title="Open ledger entries"
                            >
                              {acc.name}
                            </button>
                          ) : (
                            <span
                              className={`truncate ${
                                type === "Category" ? " tracking-wide" : ""
                              }`}
                            >
                              {acc.name}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="truncate px-3 py-2.5 font-normal text-black dark:text-slate-400">
                        {acc.category_name || "—"}
                      </td>

                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${TYPE_BADGE[type] ?? ""}`}
                        >
                          {type}
                        </span>
                      </td>

                      <td className="truncate px-3 py-2.5 font-normal text-black dark:text-slate-400">
                        {acc.vat_rate_name || "—"}
                      </td>

                      <td className="px-3 py-2.5 font-mono text-[11px] font-normal text-black dark:text-slate-400">
                        {showRange ? (
                          <span className="inline-flex items-center gap-1">
                            {acc.range_start_code || acc.code}
                            <Icon icon="tabler:arrow-right" className="h-3 w-3" />
                            {acc.range_end_code || "End"}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {isPosting && net > 0 ? (
                          <button
                            type="button"
                            onClick={() => openLedger(acc)}
                            className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
                          >
                            {formatAmount(net)}
                          </button>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {isPosting && net < 0 ? (
                          <button
                            type="button"
                            onClick={() => openLedger(acc)}
                            className="font-semibold text-violet-700 hover:underline dark:text-violet-400"
                          >
                            {formatAmount(Math.abs(net))}
                          </button>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => openLedger(acc)}
                            disabled={!isPosting}
                            title={isPosting ? "View ledger entries" : "Ledger is available for posting accounts"}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-slate-200 disabled:hover:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                          >
                            <Icon icon="tabler:report-search" className="h-3.5 w-3.5" />
                          </button>
                          {access.canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              setAccountModal({
                                mode: "edit",
                                id: acc.id,
                                subtitle: `${acc.code} · ${acc.name}`,
                              })
                            }
                            title="Edit account"
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                          >
                            <Icon icon="tabler:edit" className="h-3.5 w-3.5" />
                          </button>
                          )}
                          {access.canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ id: acc.id, code: acc.code, name: acc.name })}
                              title="Delete account"
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-rose-400 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                            >
                              <Icon icon="tabler:trash" className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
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
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      <GeneralConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Account"
        message={
          <span>
            Delete account <strong>{deleteTarget?.code} · {deleteTarget?.name}</strong>? Accounts that have sub-accounts or are
            used anywhere can&apos;t be deleted; set them to inactive instead.
          </span>
        }
        onConfirm={() => void deleteAccount()}
        onCancel={() => setDeleteTarget(null)}
        loading={deleting}
      />

      {selectedAccount && (
        <LedgerDrilldownModal
          accountId={selectedAccount.id}
          accountName={selectedAccount.name}
          accountCode={selectedAccount.code}
          onClose={() => setSelectedAccount(null)}
        />
      )}
    </div>
  );
}
