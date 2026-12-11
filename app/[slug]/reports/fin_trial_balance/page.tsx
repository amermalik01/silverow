// app/[slug]/reports/fin_trial_balance/page.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import {
  ErrorBanner,
  Field,
  FilterCard,
  GrandTotalPanel,
  GroupCard,
  KpiTiles,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
  fmtDate,
  fmtMoney,
  rkBody,
  rkFootRow,
  rkHeadRow,
  rkHeadStrong,
  rkInput,
  rkRow,
  rkTh,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type TrialBalanceRow = {
  id: string;
  accountCode: string;
  accountName: string;
  glAccountType: string;
  accountType: string;
  kind: "posting" | "heading" | "total";
  level: number;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
};

type Totals = Pick<
  TrialBalanceRow,
  "openingDebit" | "openingCredit" | "periodDebit" | "periodCredit" | "closingDebit" | "closingCredit"
>;

type AccountOption = { id: string; code: string; name: string };
type ViewType = "summary" | "detailed";
type YesNo = "yes" | "no";
type Generated = { from: Date; to: Date; viewType: ViewType; fromAccount: string; toAccount: string };

const ZERO: Totals = { openingDebit: 0, openingCredit: 0, periodDebit: 0, periodCredit: 0, closingDebit: 0, closingCredit: 0 };

/** Account types in balance sheet then P&L order. */
const TYPE_ORDER: { key: string; label: string; icon: string }[] = [
  { key: "ASSET", label: "Assets", icon: "tabler:building-bank" },
  { key: "LIABILITY", label: "Liabilities", icon: "tabler:receipt" },
  { key: "EQUITY", label: "Equity", icon: "tabler:chart-pie" },
  { key: "REVENUE", label: "Revenue", icon: "tabler:trending-up" },
  { key: "INCOME", label: "Income", icon: "tabler:trending-up" },
  { key: "COST_OF_SALES", label: "Cost of Sales", icon: "tabler:shopping-cart" },
  { key: "EXPENSE", label: "Expenses", icon: "tabler:coins" },
];

const typeInfo = (key: string) =>
  TYPE_ORDER.find((t) => t.key === key) ?? {
    key,
    label: key ? key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, " ") : "Other",
    icon: "tabler:folder",
  };

const sumRows = (rows: TrialBalanceRow[]): Totals =>
  rows.reduce(
    (acc, r) => {
      if (r.kind !== "posting") return acc;
      (Object.keys(ZERO) as (keyof Totals)[]).forEach((k) => (acc[k] += Number(r[k]) || 0));
      return acc;
    },
    { ...ZERO },
  );

const amt = (v: number) => fmtMoney(v, { dash: true });

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function TrialBalanceReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [viewType, setViewType] = useState<ViewType>("summary");
  const [fromAccount, setFromAccount] = useState("");
  const [toAccount, setToAccount] = useState("");
  const [showBalancesOpt, setShowBalancesOpt] = useState<YesNo>("yes");
  const [showMore, setShowMore] = useState(true);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  // Results
  const [rows, setRows] = useState<TrialBalanceRow[]>([]);
  const [totals, setTotals] = useState<Totals>(ZERO);
  const [activeCount, setActiveCount] = useState(0);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const showBalances = showBalancesOpt === "yes";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/reports/accounts-options")
      .then((r) => (r.ok ? r.json() : []))
      .then((data: AccountOption[]) => {
        if (!cancelled && Array.isArray(data)) setAccounts(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGenerateReport = async () => {
    if (!fromDate || !toDate) {
      setValidationError("Please choose both the From and To dates.");
      return;
    }
    if (fromDate > toDate) {
      setValidationError("The From date must be on or before the To date.");
      return;
    }
    if (fromAccount && toAccount && fromAccount > toAccount) {
      setValidationError("The From account must come before the To account.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const res = await fetch("/api/reports/trial-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromDate: format(fromDate, "yyyy-MM-dd"),
          toDate: format(toDate, "yyyy-MM-dd"),
          fromAccount,
          toAccount,
          viewType,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the trial balance.");

      setRows(Array.isArray(json.data) ? json.data : []);
      setTotals({ ...ZERO, ...(json.totals || {}) });
      setActiveCount(Number(json.accountsWithActivity) || 0);
      setGenerated({ from: fromDate, to: toDate, viewType, fromAccount, toAccount });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setFromDate(startOfMonth(new Date()));
    setToDate(startOfDay(new Date()));
    setViewType("summary");
    setFromAccount("");
    setToAccount("");
    setShowBalancesOpt("yes");
    setRows([]);
    setTotals(ZERO);
    setActiveCount(0);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  /* Summary: posting accounts grouped by account type */
  const groups = useMemo(() => {
    if (generated?.viewType !== "summary") return [];
    const map = new Map<string, TrialBalanceRow[]>();
    rows.forEach((r) => {
      const key = r.accountType || "OTHER";
      map.set(key, [...(map.get(key) ?? []), r]);
    });
    const rank = (k: string) => {
      const i = TYPE_ORDER.findIndex((t) => t.key === k);
      return i === -1 ? 99 : i;
    };
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([key, list]) => ({ key, rows: list }));
  }, [rows, generated]);

  const hasData = rows.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const periodDiff = Math.round((totals.periodDebit - totals.periodCredit) * 100) / 100;
  const closingDiff = Math.round((totals.closingDebit - totals.closingCredit) * 100) / 100;
  const balanced = Math.abs(closingDiff) < 0.01 && Math.abs(periodDiff) < 0.01;

  const accountLabel = (code: string) => {
    const a = accounts.find((x) => x.code === code);
    return a ? `${a.code} ${a.name}` : code;
  };
  const rangeText = generated
    ? generated.fromAccount || generated.toAccount
      ? ` · accounts ${generated.fromAccount || "first"} to ${generated.toAccount || "last"}`
      : ""
    : "";

  /* Export */
  const exportRows = () =>
    rows.map((r) => ({
      "G/L No.": r.accountCode,
      "Account Name": `${"  ".repeat(generated?.viewType === "detailed" ? r.level : 0)}${r.accountName}`,
      Type: r.glAccountType,
      ...(showBalances ? { "Opening Debit": r.openingDebit, "Opening Credit": r.openingCredit } : {}),
      "Period Debit": r.periodDebit,
      "Period Credit": r.periodCredit,
      ...(showBalances ? { "Closing Debit": r.closingDebit, "Closing Credit": r.closingCredit } : {}),
    }));

  const exportTo = (bookType: "xlsx" | "csv") => {
    const sheetRows = [
      ...exportRows(),
      {
        "G/L No.": "",
        "Account Name": "Total",
        Type: "",
        ...(showBalances ? { "Opening Debit": totals.openingDebit, "Opening Credit": totals.openingCredit } : {}),
        "Period Debit": totals.periodDebit,
        "Period Credit": totals.periodCredit,
        ...(showBalances ? { "Closing Debit": totals.closingDebit, "Closing Credit": totals.closingCredit } : {}),
      },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows), "Trial Balance");
    const stamp = generated ? `${format(generated.from, "yyyyMMdd")}_${format(generated.to, "yyyyMMdd")}` : format(new Date(), "yyyyMMdd");
    XLSX.writeFile(workbook, `Trial_Balance_${stamp}.${bookType}`, { bookType });
  };

  /* Table */
  const numCols = showBalances ? 6 : 2;

  const renderTable = (list: TrialBalanceRow[], footLabel: string, detailed: boolean) => {
    const t = detailed ? totals : sumRows(list);
    return (
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className={rkHeadRow}>
            <th rowSpan={2} className={`${rkTh} w-24 pl-5 align-bottom`}>
              G/L No.
            </th>
            <th rowSpan={2} className={`${rkTh} align-bottom`}>
              Account Name
            </th>
            {showBalances && (
              <th colSpan={2} className={`${rkTh} border-l border-emerald-700/60 text-center`}>
                Opening Balance
              </th>
            )}
            <th colSpan={2} className={`${rkTh} ${rkHeadStrong} border-l border-emerald-700/60 text-center`}>
              Selected Period
            </th>
            {showBalances && (
              <th colSpan={2} className={`${rkTh} border-l border-emerald-700/60 pr-5 text-center`}>
                Closing Balance
              </th>
            )}
          </tr>
          <tr className={rkHeadRow}>
            {showBalances && (
              <>
                <th className={`${rkTh} border-l border-emerald-700/60 text-right`}>Debit</th>
                <th className={`${rkTh} text-right`}>Credit</th>
              </>
            )}
            <th className={`${rkTh} ${rkHeadStrong} border-l border-emerald-700/60 text-right`}>Debit</th>
            <th className={`${rkTh} ${rkHeadStrong} text-right`}>Credit</th>
            {showBalances && (
              <>
                <th className={`${rkTh} border-l border-emerald-700/60 text-right`}>Debit</th>
                <th className={`${rkTh} pr-5 text-right`}>Credit</th>
              </>
            )}
          </tr>
        </thead>
        <tbody className={rkBody}>
          {list.map((r) => {
            const heading = r.kind === "heading";
            const total = r.kind === "total";
            return (
              <tr
                key={r.id}
                className={
                  heading
                    ? "bg-slate-50 dark:bg-slate-900/60"
                    : total
                      ? "bg-emerald-50/70 font-bold dark:bg-emerald-950/30"
                      : rkRow
                }
              >
                <td
                  className={`whitespace-nowrap px-3 py-2 pl-5 font-mono ${
                    heading || total ? "font-bold text-slate-800 dark:text-slate-100" : "font-semibold text-emerald-800 dark:text-emerald-400"
                  }`}
                >
                  {r.accountCode}
                </td>
                <td className="min-w-[220px] px-3 py-2">
                  <span
                    style={{ paddingLeft: detailed ? `${Math.min(r.level, 6) * 14}px` : undefined }}
                    className={heading ? "font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200" : total ? "font-bold" : ""}
                  >
                    {r.accountName}
                  </span>
                </td>
                {heading ? (
                  <td colSpan={numCols} />
                ) : (
                  <>
                    {showBalances && (
                      <>
                        <td className="border-l border-slate-100 px-3 py-2 text-right tabular-nums dark:border-slate-800">
                          {amt(r.openingDebit)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{amt(r.openingCredit)}</td>
                      </>
                    )}
                    <td className="border-l border-slate-100 bg-emerald-100/40 px-3 py-2 text-right font-semibold tabular-nums text-emerald-800 dark:border-slate-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                      {amt(r.periodDebit)}
                    </td>
                    <td className="bg-emerald-100/40 px-3 py-2 text-right font-semibold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                      {amt(r.periodCredit)}
                    </td>
                    {showBalances && (
                      <>
                        <td className="border-l border-slate-100 px-3 py-2 text-right font-semibold tabular-nums dark:border-slate-800">
                          {amt(r.closingDebit)}
                        </td>
                        <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{amt(r.closingCredit)}</td>
                      </>
                    )}
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className={rkFootRow}>
            <td colSpan={2} className="px-3 py-2.5 pl-5 text-right">
              {footLabel}
            </td>
            {showBalances && (
              <>
                <td className="px-3 py-2.5 text-right tabular-nums">{amt(t.openingDebit)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{amt(t.openingCredit)}</td>
              </>
            )}
            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{amt(t.periodDebit)}</td>
            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{amt(t.periodCredit)}</td>
            {showBalances && (
              <>
                <td className="px-3 py-2.5 text-right tabular-nums">{amt(t.closingDebit)}</td>
                <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{amt(t.closingCredit)}</td>
              </>
            )}
          </tr>
        </tfoot>
      </table>
    );
  };

  const accountSelect = (value: string, onChange: (v: string) => void, placeholder: string) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={rkInput}>
      <option value="">{placeholder}</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.code}>
          {a.code} · {a.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Trial Balance Ledger" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:scale"
        title="Trial Balance Ledger"
        subtitle="Opening balance, period debits and credits, and closing balance for every G/L account."
        canExport={hasData}
        onExcel={() => exportTo("xlsx")}
        onCsv={() => exportTo("csv")}
      />

      <FilterCard
        showMore={showMore}
        onToggleMore={() => setShowMore((v) => !v)}
        validationError={validationError}
        loading={loading}
        onClear={handleClearFilters}
        onGenerate={() => void handleGenerateReport()}
        more={
          <>
            <Field label="From Account">{accountSelect(fromAccount, setFromAccount, "First account")}</Field>
            <Field label="To Account">{accountSelect(toAccount, setToAccount, "Last account")}</Field>
            <Field label="Opening & Closing Balances">
              <Segmented
                value={showBalancesOpt}
                onChange={setShowBalancesOpt}
                options={[
                  { value: "yes", label: "Show" },
                  { value: "no", label: "Hide" },
                ]}
              />
            </Field>
          </>
        }
      >
        <Field label="From Date" required>
          <DatePicker
            value={fromDate}
            onChange={(d) => {
              setFromDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="To Date" required>
          <DatePicker
            value={toDate}
            onChange={(d) => {
              setToDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Layout" wide>
          <Segmented
            value={viewType}
            onChange={setViewType}
            options={[
              { value: "summary", label: "Summary (accounts with balances)" },
              { value: "detailed", label: "Detailed (full chart)" },
            ]}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Trial Balance</h1>
          <p className="text-sm">
            {companyName} · {periodText}
            {rangeText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Accounts with activity", value: activeCount.toLocaleString("en-GB"), icon: "tabler:list-numbers", tone: "emerald" },
            { label: "Period Debits", value: fmtMoney(totals.periodDebit), icon: "tabler:arrow-down-right", tone: "teal" },
            { label: "Period Credits", value: fmtMoney(totals.periodCredit), icon: "tabler:arrow-up-right", tone: "lime" },
            balanced
              ? { label: "Trial balance", value: "Balanced", icon: "tabler:circle-check", tone: "amber" }
              : {
                  label: "Out of balance by",
                  value: fmtMoney(Math.abs(Math.abs(closingDiff) >= 0.01 ? closingDiff : periodDiff)),
                  icon: "tabler:alert-triangle",
                  tone: "rose",
                },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating trial balance..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No accounts with balances for these filters." : "Set your filters and generate the trial balance."}
          hint={
            generated
              ? "Try a wider period or account range, or switch to the Detailed layout to see the full chart."
              : "Summary lists the accounts with balances grouped by type. Detailed shows the whole chart with headings and totals."
          }
        />
      ) : (
        <div className="space-y-4">
          {generated?.viewType === "detailed" ? (
            <GroupCard
              icon="tabler:sitemap"
              title="Chart of accounts"
              subtitle={`${periodText}${rangeText} · ${rows.length} rows${companyName ? ` · ${companyName}` : ""}`}
            >
              <div className="overflow-x-auto">{renderTable(rows, "Total (posting accounts)", true)}</div>
            </GroupCard>
          ) : (
            groups.map((g) => {
              const info = typeInfo(g.key);
              const t = sumRows(g.rows);
              const net = t.closingDebit - t.closingCredit;
              return (
                <GroupCard
                  key={g.key}
                  icon={info.icon}
                  title={info.label}
                  subtitle={`${g.rows.length} ${g.rows.length === 1 ? "account" : "accounts"} · ${periodText}`}
                  chips={[
                    { text: `Dr ${fmtMoney(t.periodDebit)}`, tone: "teal" },
                    { text: `Cr ${fmtMoney(t.periodCredit)}`, tone: "plain" },
                    { text: `Closing ${net < 0 ? `${fmtMoney(-net)} Cr` : `${fmtMoney(net)} Dr`}`, tone: "solid" },
                  ]}
                  collapsed={Boolean(collapsed[g.key])}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                >
                  <div className="overflow-x-auto">{renderTable(g.rows, `${info.label} Total`, false)}</div>
                </GroupCard>
              );
            })
          )}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Opening Debit / Credit", value: `${fmtMoney(totals.openingDebit)} / ${fmtMoney(totals.openingCredit)}` },
              { label: "Period Debit", value: fmtMoney(totals.periodDebit), tone: "text-emerald-100" },
              { label: "Period Credit", value: fmtMoney(totals.periodCredit), tone: "text-emerald-100" },
              { label: "Closing Debit", value: fmtMoney(totals.closingDebit) },
              { label: "Closing Credit", value: fmtMoney(totals.closingCredit) },
              {
                label: "Difference",
                value: balanced ? "0.00" : fmtMoney(closingDiff),
                tone: balanced ? "text-emerald-100" : "text-rose-200",
              },
            ]}
            note={
              <span className="inline-flex items-center gap-1.5">
                <Icon icon={balanced ? "tabler:circle-check" : "tabler:alert-triangle"} className="h-4 w-4" />
                {balanced
                  ? "Debits equal credits: the trial balance is in balance."
                  : "Debits and credits do not agree. Check for one-sided or unbalanced postings in this period."}
              </span>
            }
          />
        </div>
      )}
    </div>
  );
}
