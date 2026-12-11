// app/[slug]/reports/fin_bal_sheet/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, subYears } from "date-fns";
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

type Section = "asset" | "liability" | "equity" | "total_liabilities_equity";

interface BSReportRow {
  accountCode: string | null;
  accountName: string;
  rowType: "data" | "group_header" | "group_total" | "section_total" | "grand_total" | "calculated_group";
  section: Section;
  group: string | null;
  level: number;
  amount: number;
  priorAmount: number | null;
}

type Totals = { assets: number; liabilities: number; equity: number; unclosedProfit: number; difference: number };
type PriorTotals = Totals & { asOfDate: string };
type CompareMode = "none" | "last_year" | "custom";
type Generated = { asOf: Date; compare: boolean };

const EMPTY: Totals = { assets: 0, liabilities: 0, equity: 0, unclosedProfit: 0, difference: 0 };

const SECTIONS: { key: "asset" | "liability" | "equity"; title: string; icon: string; empty: string }[] = [
  { key: "asset", title: "Assets", icon: "tabler:building-bank", empty: "No asset balances at this date." },
  { key: "liability", title: "Liabilities", icon: "tabler:receipt", empty: "No liability balances at this date." },
  { key: "equity", title: "Equity", icon: "tabler:chart-pie", empty: "No equity balances at this date." },
];

function ChangeCell({ current, prior }: { current: number; prior: number | null }) {
  if (prior === null) return <span className="text-slate-400">—</span>;
  const diff = current - prior;
  if (Math.abs(diff) < 0.005) return <span className="text-slate-400">—</span>;
  return (
    <span className={`font-semibold ${diff > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
      {diff > 0 ? "+" : ""}
      {fmtMoney(diff)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function BalanceSheetReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [asOfDate, setAsOfDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [compareMode, setCompareMode] = useState<CompareMode>("last_year");
  const [compareDate, setCompareDate] = useState<Date | undefined>(subYears(startOfDay(new Date()), 1));
  const [showMore, setShowMore] = useState(true);

  // Results
  const [rows, setRows] = useState<BSReportRow[]>([]);
  const [totals, setTotals] = useState<Totals>(EMPTY);
  const [prior, setPrior] = useState<PriorTotals | null>(null);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleGenerateReport = async () => {
    if (!asOfDate) {
      setValidationError("Please choose the 'As at' date.");
      return;
    }
    if (compareMode === "custom" && !compareDate) {
      setValidationError("Please choose the date to compare with.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const res = await fetch("/api/reports/balance-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asOfDate: format(asOfDate, "yyyy-MM-dd"),
          comparePrior: compareMode !== "none",
          priorAsOfDate: compareMode === "custom" && compareDate ? format(compareDate, "yyyy-MM-dd") : undefined,
          format: "json",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the balance sheet.");

      setRows(Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : []);
      setTotals({ ...EMPTY, ...(json.totals || {}) });
      setPrior(json.prior || null);
      setGenerated({ asOf: asOfDate, compare: compareMode !== "none" });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setAsOfDate(startOfDay(new Date()));
    setCompareMode("last_year");
    setCompareDate(subYears(startOfDay(new Date()), 1));
    setRows([]);
    setTotals(EMPTY);
    setPrior(null);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  /* Per section: heading groups of accounts */
  const bySection = useMemo(() => {
    const out: Record<string, { groups: { name: string; lines: BSReportRow[]; total: BSReportRow | null }[]; total: BSReportRow | null }> = {};
    rows.forEach((r) => {
      const s = (out[r.section] ??= { groups: [], total: null });
      if (r.rowType === "group_header") s.groups.push({ name: r.accountName, lines: [], total: null });
      else if (r.rowType === "data") s.groups[s.groups.length - 1]?.lines.push(r);
      else if (r.rowType === "group_total") {
        const g = s.groups[s.groups.length - 1];
        if (g) g.total = r;
      } else if (r.rowType === "calculated_group" || r.rowType === "grand_total") s.total = r;
    });
    return out;
  }, [rows]);

  const accountCount = rows.filter((r) => r.rowType === "data").length;
  const hasData = Boolean(generated) && accountCount > 0;
  const comparing = Boolean(generated?.compare && prior);
  const asOfText = generated ? fmtDate(generated.asOf) : "";
  const priorText = prior ? fmtDate(prior.asOfDate) : "";
  const balanced = Math.abs(totals.difference) < 0.01;
  const liabEquity = totals.liabilities + totals.equity;

  /* Export */
  const exportTo = (bookType: "xlsx" | "csv") => {
    const sheetRows = rows.map((r) => ({
      "G/L No.": r.accountCode || "",
      Description: `${"    ".repeat(Math.max(0, r.level - 0))}${r.accountName}`,
      [`As at ${asOfText}`]: r.rowType === "group_header" || r.rowType === "section_total" ? "" : r.amount,
      ...(comparing
        ? { [`As at ${priorText}`]: r.priorAmount ?? "", Change: r.priorAmount === null ? "" : Math.round((r.amount - r.priorAmount) * 100) / 100 }
        : {}),
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows), "Balance Sheet");
    const stamp = generated ? format(generated.asOf, "yyyyMMdd") : format(new Date(), "yyyyMMdd");
    XLSX.writeFile(workbook, `Balance_Sheet_${stamp}.${bookType}`, { bookType });
  };

  const renderSection = (key: "asset" | "liability" | "equity", title: string) => {
    const s = bySection[key];
    if (!s) return null;
    const colCount = comparing ? 5 : 3;
    return (
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className={rkHeadRow}>
            <th className={`${rkTh} w-28 pl-5`}>G/L No.</th>
            <th className={rkTh}>Account</th>
            <th className={`${rkTh} ${rkHeadStrong} w-40 text-right`}>As at {asOfText}</th>
            {comparing && <th className={`${rkTh} w-40 text-right`}>As at {priorText}</th>}
            {comparing && <th className={`${rkTh} w-36 pr-5 text-right`}>Change</th>}
          </tr>
        </thead>
        <tbody className={rkBody}>
          {s.groups.map((g) => (
            <GroupRows key={g.name} group={g} colCount={colCount} comparing={comparing} />
          ))}
        </tbody>
        <tfoot>
          <tr className={rkFootRow}>
            <td colSpan={2} className="px-3 py-2.5 pl-5 text-right">
              Total {title}
            </td>
            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(s.total?.amount ?? 0)}</td>
            {comparing && <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(s.total?.priorAmount ?? 0)}</td>}
            {comparing && (
              <td className="px-3 py-2.5 pr-5 text-right tabular-nums">
                <ChangeCell current={s.total?.amount ?? 0} prior={s.total?.priorAmount ?? null} />
              </td>
            )}
          </tr>
        </tfoot>
      </table>
    );
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Balance Sheet Statement" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:scale"
        title="Balance Sheet Statement"
        subtitle="What the company owns and owes at a date: assets, liabilities and equity."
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
          compareMode === "custom" ? (
            <Field label="Compare With Date" required>
              <DatePicker
                value={compareDate}
                onChange={(d) => {
                  setCompareDate(d);
                  if (d) setValidationError(null);
                }}
                className={rkInput}
              />
            </Field>
          ) : undefined
        }
      >
        <Field label="As at Date" required>
          <DatePicker
            value={asOfDate}
            onChange={(d) => {
              setAsOfDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Compare With" wide>
          <Segmented
            value={compareMode}
            onChange={(v) => {
              setCompareMode(v);
              if (v === "custom") setShowMore(true);
            }}
            options={[
              { value: "none", label: "No comparison" },
              { value: "last_year", label: "Same date last year" },
              { value: "custom", label: "Another date" },
            ]}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Balance Sheet</h1>
          <p className="text-sm">
            {companyName} · as at {asOfText}
            {comparing ? ` · compared with ${priorText}` : ""}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Total Assets", value: fmtMoney(totals.assets), icon: "tabler:building-bank", tone: "emerald" },
            { label: "Total Liabilities", value: fmtMoney(totals.liabilities), icon: "tabler:receipt", tone: "amber" },
            {
              label: "Equity (Net Assets)",
              value: fmtMoney(totals.equity),
              icon: "tabler:chart-pie",
              tone: totals.equity < 0 ? "rose" : "teal",
            },
            balanced
              ? { label: "Balance check", value: "Balanced", icon: "tabler:circle-check", tone: "lime" }
              : { label: "Out of balance by", value: fmtMoney(Math.abs(totals.difference)), icon: "tabler:alert-triangle", tone: "rose" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Building the balance sheet..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No balances at this date." : "Choose a date and generate the balance sheet."}
          hint={
            generated
              ? "Nothing has been posted to asset, liability or equity accounts up to this date."
              : "Balances add up everything posted to the general ledger up to the 'As at' date. Compare with the same date last year or any other date."
          }
        />
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-500 print:hidden">
            As at {asOfText}
            {comparing ? ` · compared with ${priorText}` : ""}
            {companyName ? ` · ${companyName}` : ""}
          </p>

          {SECTIONS.map((sec) => {
            const s = bySection[sec.key];
            const total = s?.total?.amount ?? 0;
            const count = s?.groups.reduce((n, g) => n + g.lines.length, 0) ?? 0;
            const card = (
              <GroupCard
                key={sec.key}
                icon={sec.icon}
                title={sec.title}
                subtitle={`${count} ${count === 1 ? "account" : "accounts"} · ${s?.groups.length ?? 0} ${(s?.groups.length ?? 0) === 1 ? "group" : "groups"}`}
                chips={[
                  ...(comparing && s?.total?.priorAmount !== null && s?.total?.priorAmount !== undefined
                    ? [{ text: `Was ${fmtMoney(s.total.priorAmount)}`, tone: "plain" as const }]
                    : []),
                  { text: fmtMoney(total), tone: "solid" as const },
                ]}
                collapsed={Boolean(collapsed[sec.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))}
              >
                {count > 0 ? (
                  <div className="overflow-x-auto">{renderSection(sec.key, sec.title)}</div>
                ) : (
                  <p className="px-5 py-6 text-center text-xs text-slate-500">{sec.empty}</p>
                )}
              </GroupCard>
            );
            return sec.key === "asset" ? (
              <div key={sec.key} className="space-y-4">
                {card}
                <TotalBand
                  label="Total Assets"
                  value={totals.assets}
                  prior={comparing && prior ? prior.assets : null}
                  icon="tabler:building-bank"
                />
              </div>
            ) : (
              card
            );
          })}

          <TotalBand
            label="Total Liabilities & Equity"
            value={liabEquity}
            prior={comparing && prior ? prior.liabilities + prior.equity : null}
            icon="tabler:scale"
          />

          <GrandTotalPanel
            title={`Summary · as at ${asOfText}`}
            items={[
              { label: "Total Assets", value: fmtMoney(totals.assets) },
              { label: "Total Liabilities", value: fmtMoney(totals.liabilities), tone: "text-amber-200" },
              { label: "Net Assets", value: fmtMoney(totals.assets - totals.liabilities), tone: "text-emerald-100" },
              { label: "Total Equity", value: fmtMoney(totals.equity), tone: "text-emerald-100" },
              { label: "Profit Not Yet Closed", value: fmtMoney(totals.unclosedProfit) },
              {
                label: "Difference",
                value: balanced ? "0.00" : fmtMoney(totals.difference),
                tone: balanced ? "text-emerald-100" : "text-rose-200",
              },
            ]}
            note={
              <span className="inline-flex items-center gap-1.5">
                <Icon icon={balanced ? "tabler:circle-check" : "tabler:alert-triangle"} className="h-4 w-4" />
                {balanced
                  ? "Assets equal liabilities plus equity. Equity includes the profit or loss not yet closed to retained earnings."
                  : "Assets do not equal liabilities plus equity. Check for accounts without an account type, or unbalanced postings."}
              </span>
            }
          />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function GroupRows({
  group,
  colCount,
  comparing,
}: {
  group: { name: string; lines: BSReportRow[]; total: BSReportRow | null };
  colCount: number;
  comparing: boolean;
}) {
  return (
    <>
      <tr className="bg-slate-50 dark:bg-slate-900/60">
        <td colSpan={colCount} className="px-3 py-2 pl-5 text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
          {group.name}
        </td>
      </tr>
      {group.lines.map((r) => (
        <tr key={`${r.accountCode}-${r.accountName}`} className={rkRow}>
          <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
            {r.accountCode || "—"}
          </td>
          <td className="min-w-[220px] px-3 py-2 pl-6">
            {r.accountName}
            {!r.accountCode && (
              <span className="ml-2 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                From P&amp;L
              </span>
            )}
          </td>
          <td
            className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${
              r.amount < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"
            }`}
          >
            {fmtMoney(r.amount)}
          </td>
          {comparing && <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(r.priorAmount ?? 0)}</td>}
          {comparing && (
            <td className="px-3 py-2 pr-5 text-right tabular-nums">
              <ChangeCell current={r.amount} prior={r.priorAmount} />
            </td>
          )}
        </tr>
      ))}
      {group.total && (
        <tr className="border-t border-slate-200 bg-emerald-50/50 font-semibold dark:border-slate-700 dark:bg-emerald-950/20">
          <td colSpan={2} className="px-3 py-2 pl-5 text-right text-slate-700 dark:text-slate-200">
            {group.total.accountName}
          </td>
          <td className="px-3 py-2 text-right font-bold tabular-nums">{fmtMoney(group.total.amount)}</td>
          {comparing && <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(group.total.priorAmount ?? 0)}</td>}
          {comparing && (
            <td className="px-3 py-2 pr-5 text-right tabular-nums">
              <ChangeCell current={group.total.amount} prior={group.total.priorAmount} />
            </td>
          )}
        </tr>
      )}
    </>
  );
}

function TotalBand({ label, value, prior, icon }: { label: string; value: number; prior: number | null; icon: string }) {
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
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl text-white ${negative ? "bg-rose-600" : "bg-emerald-700"}`}>
          <Icon icon={icon} className="h-5 w-5" />
        </span>
        <p className={`text-sm font-extrabold ${negative ? "text-rose-800 dark:text-rose-200" : "text-emerald-900 dark:text-emerald-100"}`}>
          {label}
        </p>
      </div>
      <div className="text-right">
        <p className={`text-lg font-extrabold tabular-nums ${negative ? "text-rose-700 dark:text-rose-300" : "text-emerald-800 dark:text-emerald-300"}`}>
          {fmtMoney(value)}
        </p>
        {prior !== null && (
          <p className="text-[11px] text-slate-500">
            Was {fmtMoney(prior)} · <ChangeCell current={value} prior={prior} />
          </p>
        )}
      </div>
    </div>
  );
}
