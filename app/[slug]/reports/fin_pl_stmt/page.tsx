// app/[slug]/reports/fin_pl_stmt/page.tsx
//
// Profit and Loss Statement. Filters on the page; the statement opens in a pop-up with
// PDF / Excel downloads (like the Customer Ageing Report): Revenue, Cost of Sales,
// Gross Profit (with margin), Operating Expenses and Net Profit (Before Tax), against a
// previous period with the variance.

"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { ReportResultsModal } from "@/app/components/reports/ReportResultsModal";
import { downloadTablePdf, type PdfRow } from "@/lib/reports/pdf-table";
import {
  ErrorBanner,
  Field,
  FilterCard,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
  rkCard,
  rkInput,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Section = "turnover" | "cost_of_sales" | "expenses" | "gross_profit" | "net_profit";
type BlockKey = "turnover" | "cost_of_sales" | "expenses";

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
type Compare = "year" | "period" | "none";
type ShowHide = "show" | "hide";
type Generated = { from: Date; to: Date; compare: Compare; fromAccount: string; toAccount: string };

const EMPTY: Summary = { totalTurnover: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netProfit: 0 };

/** Statement sections. Costs are shown as negative figures (in brackets). */
const BLOCKS: { key: BlockKey; title: string; sign: 1 | -1 }[] = [
  { key: "turnover", title: "Revenue", sign: 1 },
  { key: "cost_of_sales", title: "Cost of Sales", sign: -1 },
  { key: "expenses", title: "Operating Expenses", sign: -1 },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "01 Jan – 31 Dec 2026", or with both years when they differ. */
function rangeLabel(from: Date | string, to: Date | string) {
  const f = typeof from === "string" ? new Date(`${from}T00:00:00`) : from;
  const t = typeof to === "string" ? new Date(`${to}T00:00:00`) : to;
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return "";
  return f.getFullYear() === t.getFullYear()
    ? `${format(f, "dd MMM")} – ${format(t, "dd MMM yyyy")}`
    : `${format(f, "dd MMM yyyy")} – ${format(t, "dd MMM yyyy")}`;
}

/** % change against the previous figure (null when there is nothing to compare with). */
function variance(current: number, previous: number | null): number | null {
  if (previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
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
  const [baseCode, setBaseCode] = useState("GBP");

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [compare, setCompare] = useState<Compare>("year");
  const [fromAccount, setFromAccount] = useState("");
  const [toAccount, setToAccount] = useState("");
  const [percentOpt, setPercentOpt] = useState<ShowHide>("hide");
  const [showMore, setShowMore] = useState(false);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  // Results
  const [rows, setRows] = useState<PLReportRow[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY);
  const [prior, setPrior] = useState<Prior | null>(null);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  // Display options in the pop-up
  const [showCodes, setShowCodes] = useState(false);
  const [showPence, setShowPence] = useState(false);

  const showPercent = percentOpt === "show";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/reports/accounts-options")
      .then((r) => (r.ok ? r.json() : []))
      .then((data: AccountOption[]) => {
        if (!cancelled && Array.isArray(data)) setAccounts(data);
      })
      .catch(() => undefined);
    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => {
        const base = Array.isArray(list) ? (list as { code?: string; is_base?: boolean }[]).find((c) => c.is_base) : null;
        if (!cancelled && base?.code) setBaseCode(base.code);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  /* Amounts: £2,538,550 / (£1,418,920) */
  const money = useMemo(() => {
    const digits = showPence ? 2 : 0;
    let f: Intl.NumberFormat;
    try {
      f = new Intl.NumberFormat("en-GB", { style: "currency", currency: baseCode, minimumFractionDigits: digits, maximumFractionDigits: digits });
    } catch {
      f = new Intl.NumberFormat("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    return (n: number) => (n < -0.004 ? `(${f.format(Math.abs(n))})` : f.format(Math.abs(n) < 0.005 ? 0 : n));
  }, [baseCode, showPence]);

  /** Plain number for the PDF (Helvetica): 2,538,550 / (1,418,920). */
  const plain = (n: number) => {
    const digits = showPence ? 2 : 0;
    const s = Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return n < -0.004 ? `(${s})` : s;
  };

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
          comparePrior: compare !== "none",
          compareMode: compare === "period" ? "period" : "year",
          format: "json",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the profit and loss statement.");

      const list: PLReportRow[] = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
      setRows(list);
      setSummary({ ...EMPTY, ...(json.summary || {}) });
      setPrior(json.prior || null);
      setGenerated({ from: fromDate, to: toDate, compare, fromAccount, toAccount });
      setCollapsed({});
      setResultsOpen(list.some((r) => r.rowType === "data"));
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
    setCompare("year");
    setFromAccount("");
    setToAccount("");
    setPercentOpt("hide");
    setRows([]);
    setSummary(EMPTY);
    setPrior(null);
    setGenerated(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  /* ---------------- Statement model ---------------- */

  const comparing = Boolean(generated && generated.compare !== "none" && prior);

  const blocks = useMemo(
    () =>
      BLOCKS.map((b) => {
        const lines = rows
          .filter((r) => r.section === b.key && r.rowType === "data")
          .map((r) => ({
            code: r.accountCode || "",
            name: r.accountName,
            current: round2(r.amount * b.sign),
            previous: r.priorAmount === null ? null : round2(r.priorAmount * b.sign),
          }));
        const totalRow = rows.find((r) => r.section === b.key && r.rowType === "section_total");
        return {
          ...b,
          lines,
          current: round2((totalRow?.amount ?? 0) * b.sign),
          previous: totalRow?.priorAmount == null ? null : round2(totalRow.priorAmount * b.sign),
        };
      }),
    [rows],
  );
  type Block = (typeof blocks)[number];

  const accountCount = rows.filter((r) => r.rowType === "data").length;
  const hasData = Boolean(generated) && accountCount > 0;

  const prev = (v: number | undefined) => (comparing && prior ? v ?? 0 : null);
  const revenue = summary.totalTurnover;
  const margin = (v: number) => (revenue ? (v / revenue) * 100 : 0);
  const prevMargin = (v: number) => (prior && prior.totalTurnover ? (v / prior.totalTurnover) * 100 : 0);
  const netLabel = summary.netProfit < 0 ? "Net Loss (Before Tax)" : "Net Profit (Before Tax)";

  const periodText = generated ? rangeLabel(generated.from, generated.to) : "";
  const priorText = prior ? rangeLabel(prior.from, prior.to) : "";
  const compareText = generated?.compare === "period" ? "previous period of the same length" : "same period last year";
  const subtitleText = [
    companyName,
    periodText,
    comparing ? `compared with ${priorText}` : "",
    generated && (generated.fromAccount || generated.toAccount)
      ? `accounts ${generated.fromAccount || "first"} to ${generated.toAccount || "last"}`
      : "",
    baseCode,
  ]
    .filter(Boolean)
    .join(" · ");
  const fileBase = `Profit_and_Loss_${generated ? `${format(generated.from, "yyyyMMdd")}_${format(generated.to, "yyyyMMdd")}` : format(new Date(), "yyyyMMdd")}`;

  /* ---------------- Variance ---------------- */

  /** Costs are shown negative: compare the cost itself, so a bigger cost is an increase. */
  const varianceFor = (current: number, previous: number | null, sign: 1 | -1) =>
    sign === -1 ? variance(-current, previous === null ? null : -previous) : variance(current, previous);

  const varianceTextFor = (current: number, previous: number | null, sign: 1 | -1) => {
    const v = varianceFor(current, previous, sign);
    if (v === null) return previous === 0 && current !== 0 ? "New" : "—";
    return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
  };

  /** Up is good for revenue and profit, bad for costs. */
  const varianceTone = (v: number | null, costLike: boolean) => {
    if (v === null || Math.abs(v) < 0.05) return "text-slate-500";
    const good = costLike ? v < 0 : v > 0;
    return good ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";
  };

  /* ---------------- Export rows (PDF + Excel) ---------------- */

  type ExportLine = {
    kind: PdfRow["kind"];
    label: string;
    code?: string;
    /** null on the Gross Margin line (percentages instead). */
    current: number | null;
    previous: number | null;
    pct: number | null;
    /** Variance as a fraction (0.176 = +17.6%), or text such as "New". */
    variance: number | string | null;
    costLike: boolean;
    isMargin?: boolean;
  };

  const exportLines = (): ExportLine[] => {
    const out: ExportLine[] = [];
    const v = (current: number, previous: number | null, sign: 1 | -1): number | string | null => {
      if (!comparing) return null;
      const x = varianceFor(current, previous, sign);
      return x === null ? varianceTextFor(current, previous, sign) : x / 100;
    };
    const block = (b: Block) => {
      out.push({
        kind: "subtotal",
        label: b.title,
        current: b.current,
        previous: comparing ? b.previous : null,
        pct: Math.abs(margin(b.current)),
        variance: v(b.current, b.previous, b.sign),
        costLike: b.sign === -1,
      });
      b.lines.forEach((l) =>
        out.push({
          kind: "row",
          label: l.name,
          code: l.code,
          current: l.current,
          previous: comparing ? l.previous : null,
          pct: Math.abs(margin(l.current)),
          variance: v(l.current, l.previous, b.sign),
          costLike: b.sign === -1,
        }),
      );
    };
    const [rev, cos, opex] = blocks;
    block(rev);
    block(cos);
    out.push({
      kind: "total",
      label: "Gross Profit",
      current: summary.grossProfit,
      previous: prev(prior?.grossProfit),
      pct: margin(summary.grossProfit),
      variance: v(summary.grossProfit, prev(prior?.grossProfit), 1),
      costLike: false,
    });
    out.push({ kind: "row", label: "Gross Margin", current: null, previous: null, pct: null, variance: null, costLike: false, isMargin: true });
    block(opex);
    out.push({
      kind: "grand",
      label: netLabel,
      current: summary.netProfit,
      previous: prev(prior?.netProfit),
      pct: margin(summary.netProfit),
      variance: v(summary.netProfit, prev(prior?.netProfit), 1),
      costLike: false,
    });
    return out;
  };

  const exportToExcel = () => {
    const lines = exportLines();
    const headers = [
      ...(showCodes ? ["G/L No."] : []),
      "Account",
      `Current Period (${periodText})`,
      ...(showPercent ? ["% of Revenue"] : []),
      ...(comparing ? [`Previous Period (${priorText})`, "Variance"] : []),
    ];
    const aoa: (string | number | null)[][] = [["Profit and Loss Statement"], [subtitleText], [], headers];
    lines.forEach((l) => {
      aoa.push([
        ...(showCodes ? [l.code || ""] : []),
        l.kind === "row" && !l.isMargin ? `    ${l.label}` : l.label,
        l.isMargin ? round2(margin(summary.grossProfit)) / 100 : l.current,
        ...(showPercent ? [l.isMargin || l.pct === null ? null : round2(l.pct) / 100] : []),
        ...(comparing ? [l.isMargin ? round2(prevMargin(prior?.grossProfit ?? 0)) / 100 : l.previous, l.isMargin ? null : l.variance] : []),
      ]);
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // Number formats: amounts with brackets for negatives, percentages
    const lead = showCodes ? 2 : 1;
    const moneyFmt = showPence ? "#,##0.00;(#,##0.00);-" : "#,##0;(#,##0);-";
    lines.forEach((l, i) => {
      const r = 4 + i;
      const set = (c: number, z: string) => {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = z;
      };
      let c = lead;
      set(c++, l.isMargin ? "0.0%" : moneyFmt);
      if (showPercent) set(c++, "0.0%");
      if (comparing) {
        set(c++, l.isMargin ? "0.0%" : moneyFmt);
        set(c++, "+0.0%;-0.0%;0.0%");
      }
    });
    ws["!cols"] = headers.map((h, i) => ({ wch: i === lead - 1 ? 40 : i < lead - 1 ? 12 : Math.max(16, Math.min(34, h.length + 2)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Profit and Loss");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportToPdf = async () => {
    const lines = exportLines();
    const columns = [
      ...(showCodes ? [{ header: "G/L No.", width: 0.8, align: "left" as const }] : []),
      { header: "Account", width: 3, align: "left" as const },
      { header: `Current Period (${periodText})`, width: 1.6, align: "right" as const },
      ...(showPercent ? [{ header: "% of Revenue", width: 0.9, align: "right" as const }] : []),
      ...(comparing
        ? [
            { header: `Previous Period (${priorText})`, width: 1.6, align: "right" as const },
            { header: "Variance", width: 0.9, align: "right" as const },
          ]
        : []),
    ];
    const varianceCol = columns.length - 1;
    try {
      setPdfBusy(true);
      await downloadTablePdf(
        {
          title: "Profit and Loss Statement",
          subtitle: subtitleText,
          figures: [
            { label: "Revenue", value: `${baseCode} ${plain(summary.totalTurnover)}` },
            { label: `Gross Profit (${margin(summary.grossProfit).toFixed(1)}%)`, value: `${baseCode} ${plain(summary.grossProfit)}` },
            { label: "Operating Expenses", value: `${baseCode} ${plain(-summary.expenses)}` },
            { label: `${netLabel} (${margin(summary.netProfit).toFixed(1)}%)`, value: `${baseCode} ${plain(summary.netProfit)}` },
          ],
          columns,
          rows: lines.map((l) => {
            const varianceCell =
              l.variance === null ? "" : typeof l.variance === "string" ? l.variance : `${l.variance > 0 ? "+" : ""}${(l.variance * 100).toFixed(1)}%`;
            const cells = [
              ...(showCodes ? [l.code || ""] : []),
              l.kind === "row" && !l.isMargin ? `   ${l.label}` : l.label,
              l.isMargin ? `${margin(summary.grossProfit).toFixed(1)}%` : l.current === null ? "" : plain(l.current),
              ...(showPercent ? [l.isMargin || l.pct === null ? "" : `${l.pct.toFixed(1)}%`] : []),
              ...(comparing
                ? [
                    l.isMargin ? `${prevMargin(prior?.grossProfit ?? 0).toFixed(1)}%` : l.previous === null ? "-" : plain(l.previous),
                    l.isMargin ? "" : varianceCell,
                  ]
                : []),
            ];
            const bad =
              comparing && typeof l.variance === "number" && Math.abs(l.variance) >= 0.0005 && (l.costLike ? l.variance > 0 : l.variance < 0);
            return { kind: l.kind, cells, red: bad ? [varianceCol] : [] };
          }),
          note: `${comparing ? `Compared with ${priorText} (${compareText}). ` : ""}Costs are shown in brackets. Figures come from posted general ledger entries, by posting date.`,
        },
        fileBase,
      );
    } catch (err) {
      console.error(err);
      setLoadError("The PDF could not be created. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };

  /* ---------------- KPI cards ---------------- */

  const kpiCards = [
    {
      label: "Revenue",
      value: money(summary.totalTurnover),
      icon: "tabler:trending-up",
      change: comparing ? variance(summary.totalTurnover, prior?.totalTurnover ?? 0) : undefined,
      goodWhenUp: true,
      aside: undefined,
    },
    {
      label: "Gross Profit",
      value: money(summary.grossProfit),
      icon: "tabler:chart-bar",
      change: comparing ? variance(summary.grossProfit, prior?.grossProfit ?? 0) : undefined,
      goodWhenUp: true,
      aside: comparing ? undefined : { text: `${margin(summary.grossProfit).toFixed(1)}%`, hint: "gross margin", tone: "good" as const },
    },
    {
      label: "Operating Expenses",
      value: money(-summary.expenses),
      icon: "tabler:coins",
      change: comparing ? variance(summary.expenses, prior?.expenses ?? 0) : undefined,
      goodWhenUp: false,
      aside: comparing ? undefined : { text: `${margin(summary.expenses).toFixed(1)}%`, hint: "of revenue", tone: "warn" as const },
    },
    {
      label: summary.netProfit < 0 ? "Net Loss" : "Net Profit",
      value: money(summary.netProfit),
      icon: summary.netProfit < 0 ? "tabler:trending-down" : "tabler:chart-bar",
      change: comparing ? variance(summary.netProfit, prior?.netProfit ?? 0) : undefined,
      goodWhenUp: true,
      aside: comparing
        ? undefined
        : { text: `${margin(summary.netProfit).toFixed(1)}%`, hint: "net margin", tone: summary.netProfit < 0 ? ("bad" as const) : ("good" as const) },
    },
  ];

  /* ---------------- On-screen statement ---------------- */

  const colCount = 2 + (showPercent ? 1 : 0) + (comparing ? 2 : 0);
  const amountCls = "whitespace-nowrap px-4 text-right tabular-nums";
  const pctText = (v: number) => (revenue ? `${v.toFixed(1)}%` : "—");

  const renderBlock = (b: Block) => {
    const isOpen = !collapsed[b.key];
    const costLike = b.sign === -1;
    return (
      <Fragment key={b.key}>
        <tr>
          <td colSpan={colCount} className="h-2" />
        </tr>
        <tr className="bg-emerald-50 text-[15px] text-slate-900 dark:bg-emerald-950/30 dark:text-white">
          <td className="rounded-l-lg px-3 py-2.5">
            <button
              type="button"
              onClick={() => setCollapsed((p) => ({ ...p, [b.key]: !p[b.key] }))}
              aria-expanded={isOpen}
              title={isOpen ? "Hide accounts" : "Show accounts"}
              className="inline-flex items-center gap-2 font-bold"
            >
              <Icon icon="tabler:chevron-down" className={`h-4 w-4 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
              {b.title}
              {!isOpen && (
                <span className="text-xs font-medium text-slate-500">
                  {b.lines.length} {b.lines.length === 1 ? "account" : "accounts"}
                </span>
              )}
            </button>
          </td>
          <td className={`${amountCls} py-2.5 font-bold ${!comparing && !showPercent ? "rounded-r-lg" : ""}`}>{money(b.current)}</td>
          {showPercent && (
            <td className={`${amountCls} py-2.5 text-slate-500 ${!comparing ? "rounded-r-lg" : ""}`}>{pctText(Math.abs(margin(b.current)))}</td>
          )}
          {comparing && (
            <>
              <td className={`${amountCls} py-2.5 font-bold`}>{b.previous === null ? "–" : money(b.previous)}</td>
              <td className={`${amountCls} rounded-r-lg py-2.5 pr-5 font-bold ${varianceTone(varianceFor(b.current, b.previous, b.sign), costLike)}`}>
                {varianceTextFor(b.current, b.previous, b.sign)}
              </td>
            </>
          )}
        </tr>
        {isOpen &&
          (b.lines.length === 0 ? (
            <tr>
              <td colSpan={colCount} className="px-10 py-2.5 text-xs text-slate-500">
                Nothing posted in this period.
              </td>
            </tr>
          ) : (
            b.lines.map((l) => (
              <tr
                key={`${b.key}-${l.code}-${l.name}`}
                className="text-[13px] text-slate-800 transition hover:bg-emerald-50/40 dark:text-slate-200 dark:hover:bg-emerald-950/20"
              >
                <td className="border-b border-slate-100 px-3 py-2 pl-10 dark:border-slate-800">
                  {showCodes && l.code && <span className="mr-2 font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{l.code}</span>}
                  {l.name}
                </td>
                <td className={`${amountCls} border-b border-slate-100 py-2 dark:border-slate-800`}>{money(l.current)}</td>
                {showPercent && (
                  <td className={`${amountCls} border-b border-slate-100 py-2 text-slate-500 dark:border-slate-800`}>{pctText(Math.abs(margin(l.current)))}</td>
                )}
                {comparing && (
                  <>
                    <td className={`${amountCls} border-b border-slate-100 py-2 dark:border-slate-800`}>{l.previous === null ? "–" : money(l.previous)}</td>
                    <td
                      className={`${amountCls} border-b border-slate-100 py-2 pr-5 font-medium dark:border-slate-800 ${varianceTone(varianceFor(l.current, l.previous, b.sign), costLike)}`}
                    >
                      {varianceTextFor(l.current, l.previous, b.sign)}
                    </td>
                  </>
                )}
              </tr>
            ))
          ))}
      </Fragment>
    );
  };

  const [revBlock, cosBlock, opexBlock] = blocks;
  const lastCell = (rounded: string) => (!comparing && !showPercent ? rounded : "");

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
        icon="tabler:building-bank"
        title="Profit and Loss Statement"
        subtitle="Revenue, cost of sales, gross profit, operating expenses and net profit for a period."
        canExport={hasData}
        onExcel={exportToExcel}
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
            <Field label="From Account">
              <select value={fromAccount} onChange={(e) => setFromAccount(e.target.value)} className={rkInput}>
                <option value="">First account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.code}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="To Account">
              <select value={toAccount} onChange={(e) => setToAccount(e.target.value)} className={rkInput}>
                <option value="">Last account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.code}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="% of Revenue">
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
              { value: "year", label: "Same period last year" },
              { value: "period", label: "Previous period" },
              { value: "none", label: "No comparison" },
            ]}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {loading ? (
        <ReportLoading text="Calculating profit and loss..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No income or expenses in this period." : "Set your filters and generate the statement."}
          hint={
            generated
              ? "Nothing was posted to revenue, cost of sales or expense accounts. Try a wider period or account range."
              : "Results open in a pop-up, with PDF and Excel downloads. Revenue less cost of sales gives gross profit; less operating expenses gives net profit."
          }
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon="tabler:report-analytics" className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Profit and Loss Statement is ready</p>
              <p className="text-xs text-slate-500">
                {periodText} · {accountCount} {accountCount === 1 ? "account" : "accounts"} · {netLabel} {money(summary.netProfit)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResultsOpen(true)}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:eye" className="h-5 w-5" />
            View Results
          </button>
        </section>
      )}

      <ReportResultsModal
        open={resultsOpen && hasData}
        icon="tabler:building-bank"
        title="Profit and Loss Statement"
        subtitle={subtitleText}
        onClose={() => setResultsOpen(false)}
        onPdf={() => void exportToPdf()}
        onExcel={exportToExcel}
        pdfBusy={pdfBusy}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Show</span>
            {[
              { on: showCodes, set: setShowCodes, label: "G/L No." },
              { on: showPercent, set: (v: boolean) => setPercentOpt(v ? "show" : "hide"), label: "% of Revenue" },
              { on: showPence, set: setShowPence, label: "Pence" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => o.set(!o.on)}
                aria-pressed={o.on}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                  o.on
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-slate-200 bg-white text-slate-600 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                <Icon icon={o.on ? "tabler:check" : "tabler:plus"} className="h-3.5 w-3.5" />
                {o.label}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCollapsed({})}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <Icon icon="tabler:arrows-maximize" className="h-3.5 w-3.5" />
                Expand all
              </button>
              <button
                type="button"
                onClick={() => setCollapsed({ turnover: true, cost_of_sales: true, expenses: true })}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <Icon icon="tabler:arrows-minimize" className="h-3.5 w-3.5" />
                Collapse all
              </button>
            </span>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpiCards.map((card, index) => (
            <KpiCard
              key={card.label}
              tone={KPI_TONE_ORDER[index % KPI_TONE_ORDER.length]}
              icon={card.icon}
              label={card.label}
              value={card.value}
              change={card.change}
              changeLabel={comparing ? `vs. ${priorText}` : undefined}
              goodWhenUp={card.goodWhenUp}
              aside={card.aside}
            />
          ))}
        </div>

        <section className={`${rkCard} overflow-hidden`}>
          <div className="overflow-x-auto p-2">
            <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
              <thead>
                <tr className="text-[13px] text-slate-900 dark:text-white">
                  <th className="rounded-l-lg bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Account</th>
                  <th className={`w-48 bg-slate-50 px-4 py-3 text-right dark:bg-slate-900/60 ${lastCell("rounded-r-lg")}`}>
                    <span className="block font-bold">Current Period</span>
                    <span className="block text-[11px] font-normal text-slate-500">({periodText})</span>
                  </th>
                  {showPercent && (
                    <th className={`w-28 bg-slate-50 px-4 py-3 text-right font-bold dark:bg-slate-900/60 ${!comparing ? "rounded-r-lg" : ""}`}>
                      % of Revenue
                    </th>
                  )}
                  {comparing && (
                    <>
                      <th className="w-48 bg-slate-50 px-4 py-3 text-right dark:bg-slate-900/60">
                        <span className="block font-bold">Previous Period</span>
                        <span className="block text-[11px] font-normal text-slate-500">({priorText})</span>
                      </th>
                      <th className="w-28 rounded-r-lg bg-slate-50 px-4 py-3 pr-5 text-right font-bold dark:bg-slate-900/60">Variance</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {renderBlock(revBlock)}
                {renderBlock(cosBlock)}

                {/* Gross Profit + Gross Margin */}
                <tr>
                  <td colSpan={colCount} className="h-2" />
                </tr>
                <tr className="bg-emerald-50 text-[15px] text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                  <td className="rounded-tl-lg px-3 pb-0.5 pl-9 pt-3 font-bold">Gross Profit</td>
                  <td className={`${amountCls} pb-0.5 pt-3 font-bold ${summary.grossProfit < 0 ? "text-rose-600" : ""} ${lastCell("rounded-tr-lg")}`}>
                    {money(summary.grossProfit)}
                  </td>
                  {showPercent && (
                    <td className={`${amountCls} pb-0.5 pt-3 text-slate-500 ${!comparing ? "rounded-tr-lg" : ""}`}>{pctText(margin(summary.grossProfit))}</td>
                  )}
                  {comparing && (
                    <>
                      <td className={`${amountCls} pb-0.5 pt-3 font-bold`}>{money(prior?.grossProfit ?? 0)}</td>
                      <td
                        className={`${amountCls} rounded-tr-lg pb-0.5 pr-5 pt-3 font-bold ${varianceTone(varianceFor(summary.grossProfit, prev(prior?.grossProfit), 1), false)}`}
                      >
                        {varianceTextFor(summary.grossProfit, prev(prior?.grossProfit), 1)}
                      </td>
                    </>
                  )}
                </tr>
                <tr className="bg-emerald-50 text-[13px] italic text-slate-600 dark:bg-emerald-950/30 dark:text-slate-300">
                  <td className="rounded-bl-lg px-3 pb-3 pl-9 pt-0.5">Gross Margin</td>
                  <td className={`${amountCls} pb-3 pt-0.5 ${lastCell("rounded-br-lg")}`}>{pctText(margin(summary.grossProfit))}</td>
                  {showPercent && <td className={`pb-3 pt-0.5 ${!comparing ? "rounded-br-lg" : ""}`} />}
                  {comparing && (
                    <>
                      <td className={`${amountCls} pb-3 pt-0.5`}>{prior?.totalTurnover ? `${prevMargin(prior.grossProfit).toFixed(1)}%` : "—"}</td>
                      <td className="rounded-br-lg pb-3 pt-0.5" />
                    </>
                  )}
                </tr>

                {renderBlock(opexBlock)}

                {/* Net Profit (Before Tax) */}
                <tr>
                  <td colSpan={colCount} className="h-3" />
                </tr>
                <tr className={`text-[15px] font-bold text-white ${summary.netProfit < 0 ? "bg-rose-700" : "bg-emerald-900"}`}>
                  <td className="rounded-l-lg px-3 py-3.5 pl-9">{netLabel}</td>
                  <td className={`${amountCls} py-3.5 ${lastCell("rounded-r-lg")}`}>{money(summary.netProfit)}</td>
                  {showPercent && (
                    <td className={`${amountCls} py-3.5 font-semibold text-white/80 ${!comparing ? "rounded-r-lg" : ""}`}>{pctText(margin(summary.netProfit))}</td>
                  )}
                  {comparing && (
                    <>
                      <td className={`${amountCls} py-3.5`}>{money(prior?.netProfit ?? 0)}</td>
                      <td className={`${amountCls} rounded-r-lg py-3.5 pr-5`}>{varianceTextFor(summary.netProfit, prev(prior?.netProfit), 1)}</td>
                    </>
                  )}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800">
            {comparing ? `Previous period: ${priorText} (${compareText}). ` : ""}
            Costs are shown in brackets. Figures come from posted general ledger entries, by posting date, in {baseCode}.
          </p>
        </section>
      </ReportResultsModal>
    </div>
  );
}
