// app/[slug]/reports/fin_pl_stmt/page.tsx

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

type Section = "turnover" | "cost_of_sales" | "expenses" | "gross_profit" | "net_profit";

interface PLReportRow {
  accountCode: string | null;
  accountName: string;
  rowType: "data" | "section_header" | "section_total" | "grand_total" | "calculated_group";
  section: Section;
  level: number;
  amount: number;
  percentageOfTurnover: number;
  priorAmount: number | null;
}

type Summary = { totalTurnover: number; costOfSales: number; grossProfit: number; expenses: number; netProfit: number };
type Prior = Summary & { from: string; to: string };
type AccountOption = { id: string; code: string; name: string };
type Compare = "none" | "prior";
type ShowHide = "show" | "hide";
type Generated = { from: Date; to: Date; compare: boolean; fromAccount: string; toAccount: string };

const EMPTY: Summary = { totalTurnover: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netProfit: 0 };

const SECTIONS: { key: "turnover" | "cost_of_sales" | "expenses"; title: string; icon: string; empty: string }[] = [
  { key: "turnover", title: "Turnover", icon: "tabler:trending-up", empty: "No turnover in this period." },
  { key: "cost_of_sales", title: "Cost of Sales", icon: "tabler:shopping-cart", empty: "No cost of sales in this period." },
  { key: "expenses", title: "Expenses", icon: "tabler:coins", empty: "No expenses in this period." },
];

const fmtPct = (v: number) => `${v.toFixed(1)}%`;

/** Change against the prior period, as a %. */
function changePct(current: number, prior: number | null): number | null {
  if (prior === null) return null;
  if (prior === 0) return current === 0 ? 0 : null;
  return ((current - prior) / Math.abs(prior)) * 100;
}

function ChangeCell({ current, priorValue, costLike }: { current: number; priorValue: number | null; costLike: boolean }) {
  const c = changePct(current, priorValue);
  if (c === null) return <span className="text-slate-400">{priorValue === 0 && current !== 0 ? "New" : "—"}</span>;
  const good = costLike ? c <= 0 : c >= 0;
  return (
    <span className={`font-semibold ${Math.abs(c) < 0.05 ? "text-slate-500" : good ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
      {c > 0 ? "+" : ""}
      {c.toFixed(1)}%
    </span>
  );
}

/* A highlighted result line (Gross Profit / Net Profit) between the sections */
function ResultBand({
label,
value,
priorValue,
icon,
marginPct,
showPercent,
comparing,
}: {
label: string;
value: number;
priorValue: number | null;
icon: string;
marginPct: number;
showPercent: boolean;
comparing: boolean;
}) {
  const negative = value < 0;
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 ${
        negative
          ? "border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30"
          : "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30"
      }`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-xl text-white ${negative ? "bg-rose-600" : "bg-emerald-700"}`}
        >
          <Icon icon={icon} className="h-5 w-5" />
        </span>
        <div>
          <p className={`text-sm font-extrabold ${negative ? "text-rose-800 dark:text-rose-200" : "text-emerald-900 dark:text-emerald-100"}`}>
            {label}
          </p>
          {showPercent && <p className="text-[11px] text-slate-500">{fmtPct(marginPct)} of turnover</p>}
        </div>
      </div>
      <div className="text-right">
        <p className={`text-lg font-extrabold tabular-nums ${negative ? "text-rose-700 dark:text-rose-300" : "text-emerald-800 dark:text-emerald-300"}`}>
          {fmtMoney(value)}
        </p>
        {comparing && priorValue !== null && (
          <p className="text-[11px] text-slate-500">
            Prior {fmtMoney(priorValue)} · <ChangeCell current={value} priorValue={priorValue} costLike={false} />
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function ProfitAndLossReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [compare, setCompare] = useState<Compare>("none");
  const [fromAccount, setFromAccount] = useState("");
  const [toAccount, setToAccount] = useState("");
  const [percentOpt, setPercentOpt] = useState<ShowHide>("show");
  const [showMore, setShowMore] = useState(true);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  // Results
  const [rows, setRows] = useState<PLReportRow[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY);
  const [prior, setPrior] = useState<Prior | null>(null);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const showPercent = percentOpt === "show";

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
      const res = await fetch("/api/reports/profit-loss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromDate: format(fromDate, "yyyy-MM-dd"),
          toDate: format(toDate, "yyyy-MM-dd"),
          fromAccount,
          toAccount,
          comparePrior: compare === "prior",
          format: "json",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the profit and loss statement.");

      setRows(Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : []);
      setSummary({ ...EMPTY, ...(json.summary || {}) });
      setPrior(json.prior || null);
      setGenerated({ from: fromDate, to: toDate, compare: compare === "prior", fromAccount, toAccount });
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
    setCompare("none");
    setFromAccount("");
    setToAccount("");
    setPercentOpt("show");
    setRows([]);
    setSummary(EMPTY);
    setPrior(null);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const bySection = useMemo(() => {
    const map: Record<string, { lines: PLReportRow[]; total: PLReportRow | null }> = {};
    rows.forEach((r) => {
      const s = (map[r.section] ??= { lines: [], total: null });
      if (r.rowType === "data") s.lines.push(r);
      else if (r.rowType === "section_total" || r.rowType === "calculated_group" || r.rowType === "grand_total") s.total = r;
    });
    return map;
  }, [rows]);

  const accountCount = rows.filter((r) => r.rowType === "data").length;
  const generatedOnce = Boolean(generated);
  const hasData = generatedOnce && accountCount > 0;
  const comparing = Boolean(generated?.compare && prior);
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const priorText = prior ? `${fmtDate(prior.from)} – ${fmtDate(prior.to)}` : "";
  const rangeText =
    generated && (generated.fromAccount || generated.toAccount)
      ? ` · accounts ${generated.fromAccount || "first"} to ${generated.toAccount || "last"}`
      : "";
  const isLoss = summary.netProfit < 0;
  const margin = (v: number) => (summary.totalTurnover ? (v / summary.totalTurnover) * 100 : 0);

  /* Export */
  const exportTo = (bookType: "xlsx" | "csv") => {
    const sheetRows = rows.map((r) => ({
      "G/L No.": r.accountCode || "",
      Description: `${r.level ? "    " : ""}${r.accountName}`,
      [`Amount (${periodText})`]: r.rowType === "section_header" ? "" : r.amount,
      ...(showPercent ? { "% of Turnover": r.rowType === "section_header" ? "" : Number(r.percentageOfTurnover.toFixed(1)) } : {}),
      ...(comparing ? { [`Prior (${priorText})`]: r.priorAmount ?? "" } : {}),
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows), "Profit and Loss");
    const stamp = generated ? `${format(generated.from, "yyyyMMdd")}_${format(generated.to, "yyyyMMdd")}` : format(new Date(), "yyyyMMdd");
    XLSX.writeFile(workbook, `Profit_and_Loss_${stamp}.${bookType}`, { bookType });
  };

  const renderSection = (key: "turnover" | "cost_of_sales" | "expenses", title: string) => {
    const s = bySection[key] ?? { lines: [], total: null };
    const costLike = key !== "turnover";
    const total = s.total?.amount ?? 0;
    return (
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className={rkHeadRow}>
            <th className={`${rkTh} w-28 pl-5`}>G/L No.</th>
            <th className={rkTh}>Account</th>
            <th className={`${rkTh} ${rkHeadStrong} w-40 text-right`}>This Period</th>
            {showPercent && <th className={`${rkTh} w-28 text-right`}>% of Turnover</th>}
            {comparing && <th className={`${rkTh} w-40 text-right`}>Prior Period</th>}
            {comparing && <th className={`${rkTh} w-24 pr-5 text-right`}>Change</th>}
          </tr>
        </thead>
        <tbody className={rkBody}>
          {s.lines.map((r) => (
            <tr key={`${r.accountCode}-${r.accountName}`} className={rkRow}>
              <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                {r.accountCode}
              </td>
              <td className="min-w-[220px] px-3 py-2">{r.accountName}</td>
              <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                {fmtMoney(r.amount)}
              </td>
              {showPercent && <td className="px-3 py-2 text-right tabular-nums text-slate-500">{fmtPct(r.percentageOfTurnover)}</td>}
              {comparing && <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(r.priorAmount ?? 0)}</td>}
              {comparing && (
                <td className="px-3 py-2 pr-5 text-right tabular-nums">
                  <ChangeCell current={r.amount} priorValue={r.priorAmount} costLike={costLike} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={rkFootRow}>
            <td colSpan={2} className="px-3 py-2.5 pl-5 text-right">
              Total {title}
            </td>
            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(total)}</td>
            {showPercent && <td className="px-3 py-2.5 text-right tabular-nums">{fmtPct(s.total?.percentageOfTurnover ?? 0)}</td>}
            {comparing && <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(s.total?.priorAmount ?? 0)}</td>}
            {comparing && (
              <td className="px-3 py-2.5 pr-5 text-right tabular-nums">
                <ChangeCell current={total} priorValue={s.total?.priorAmount ?? null} costLike={costLike} />
              </td>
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
          { label: "Profit and Loss Statement" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:report-money"
        title="Profit and Loss Statement"
        subtitle="Turnover, cost of sales, gross profit, expenses and net profit for a period."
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
            <Field label="% of Total Turnover">
              <Segmented
                value={percentOpt}
                onChange={setPercentOpt}
                options={[
                  { value: "show", label: "Show" },
                  { value: "hide", label: "Hide" },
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
        <Field label="Compare With" wide>
          <Segmented
            value={compare}
            onChange={setCompare}
            options={[
              { value: "none", label: "No comparison" },
              { value: "prior", label: "Prior period" },
            ]}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Profit and Loss Statement</h1>
          <p className="text-sm">
            {companyName} · {periodText}
            {comparing ? ` · compared with ${priorText}` : ""}
            {rangeText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Turnover", value: fmtMoney(summary.totalTurnover), icon: "tabler:trending-up", tone: "emerald" },
            {
              label: `Gross Profit · ${fmtPct(margin(summary.grossProfit))}`,
              value: fmtMoney(summary.grossProfit),
              icon: "tabler:chart-bar",
              tone: summary.grossProfit < 0 ? "rose" : "teal",
            },
            { label: "Expenses", value: fmtMoney(summary.expenses), icon: "tabler:coins", tone: "amber" },
            {
              label: `${isLoss ? "Net Loss" : "Net Profit"} · ${fmtPct(margin(summary.netProfit))}`,
              value: fmtMoney(summary.netProfit),
              icon: isLoss ? "tabler:trending-down" : "tabler:pig-money",
              tone: isLoss ? "rose" : "lime",
            },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Calculating profit and loss..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generatedOnce ? "No income or expenses in this period." : "Set your filters and generate the statement."}
          hint={
            generatedOnce
              ? "Nothing was posted to turnover, cost of sales or expense accounts. Try a wider period or account range."
              : "Turnover less cost of sales gives gross profit; less expenses gives net profit. Compare with the prior period of the same length."
          }
        />
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-500 print:hidden">
            {periodText}
            {comparing ? ` · compared with ${priorText}` : ""}
            {rangeText}
            {companyName ? ` · ${companyName}` : ""}
          </p>

          {SECTIONS.map((sec) => {
            const s = bySection[sec.key];
            const total = s?.total?.amount ?? 0;
            const node = (
              <GroupCard
                key={sec.key}
                icon={sec.icon}
                title={sec.title}
                subtitle={`${s?.lines.length ?? 0} ${(s?.lines.length ?? 0) === 1 ? "account" : "accounts"}`}
                chips={[
                  ...(showPercent && sec.key !== "turnover" ? [{ text: `${fmtPct(margin(total))} of turnover`, tone: "plain" as const }] : []),
                  { text: fmtMoney(total), tone: "solid" as const },
                ]}
                collapsed={Boolean(collapsed[sec.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))}
              >
                {s && s.lines.length > 0 ? (
                  <div className="overflow-x-auto">{renderSection(sec.key, sec.title)}</div>
                ) : (
                  <p className="px-5 py-6 text-center text-xs text-slate-500">{sec.empty}</p>
                )}
              </GroupCard>
            );
            return sec.key === "cost_of_sales" ? (
              <div key={sec.key} className="space-y-4">
                {node}
                <ResultBand
                  label="Gross Profit"
                  value={summary.grossProfit}
                  priorValue={prior ? prior.grossProfit : null}
                  icon="tabler:chart-bar"
                  marginPct={margin(summary.grossProfit)}
                  showPercent={showPercent}
                  comparing={comparing}
                />
              </div>
            ) : (
              node
            );
          })}

          <ResultBand
            label={isLoss ? "Net Loss" : "Net Profit"}
            value={summary.netProfit}
            priorValue={prior ? prior.netProfit : null}
            icon={isLoss ? "tabler:trending-down" : "tabler:pig-money"}
            marginPct={margin(summary.netProfit)}
            showPercent={showPercent}
            comparing={comparing}
          />

          <GrandTotalPanel
            title={`Summary · ${periodText}`}
            items={[
              { label: "Turnover", value: fmtMoney(summary.totalTurnover) },
              { label: "Cost of Sales", value: fmtMoney(summary.costOfSales), tone: "text-amber-200" },
              { label: `Gross Profit (${fmtPct(margin(summary.grossProfit))})`, value: fmtMoney(summary.grossProfit), tone: "text-emerald-100" },
              { label: "Expenses", value: fmtMoney(summary.expenses), tone: "text-amber-200" },
              {
                label: `${isLoss ? "Net Loss" : "Net Profit"} (${fmtPct(margin(summary.netProfit))})`,
                value: fmtMoney(summary.netProfit),
                tone: isLoss ? "text-rose-200" : "text-emerald-100",
              },
              {
                label: comparing ? "Prior Period Net" : "Accounts",
                value: comparing && prior ? fmtMoney(prior.netProfit) : accountCount.toLocaleString("en-GB"),
              },
            ]}
            note={
              comparing
                ? `Prior period: ${priorText}, the same number of days just before this period.`
                : "Figures come from posted general ledger entries, by posting date."
            }
          />
        </div>
      )}
    </div>
  );
}
