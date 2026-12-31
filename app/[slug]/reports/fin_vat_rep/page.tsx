// app/[slug]/reports/fin_vat_rep/page.tsx
// VAT Report (UK VAT return, boxes 1–9) from posted documents. Same look as the Supplier
// Ageing Report: filters on the page, results in a pop-up with PDF / Excel downloads.
//   Generate Report             → the nine boxes
//   Detailed VAT Report         → every document behind them, by VAT business group and rate
//   Open Entries Before Date From → open (unsubmitted) documents dated before the period
// Submit VAT Return: online to HMRC (Making Tax Digital) or recorded as submitted by other means;
// both close the entries they cover and can post the VAT settlement journal.

"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { endOfMonth, format, startOfMonth, subMonths } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { ReportResultsModal } from "@/app/components/reports/ReportResultsModal";
import VatReturnsDialog from "@/app/components/reports/vat/VatReturnsDialog";
import VatSettingsDialog from "@/app/components/reports/vat/VatSettingsDialog";
import VatSubmitDialog from "@/app/components/reports/vat/VatSubmitDialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { downloadTablePdf, type PdfRowKind } from "@/lib/reports/pdf-table";
import type { VatEntry, VatReportResult, VatStatusFilter } from "@/lib/reports/vat-boxes";
import {
  ErrorBanner,
  Field,
  FilterCard,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
  fmtDate,
  rkCard,
  rkInput,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type View = "summary" | "detailed" | "open_before";

const VIEW_TITLE: Record<View, string> = {
  summary: "VAT Report",
  detailed: "VAT Report – Detailed",
  open_before: "VAT Report – Open Entries Before Date From",
};

const STATUS_LABEL: Record<VatStatusFilter, string> = { open: "Open", closed: "Closed", all: "Open & Closed" };

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Plain amount, negatives in brackets: 1,200.00 / (350.00). */
const fmtNum = (v: number) => {
  const t = Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < -0.004 ? `(${t})` : t;
};
const neg = (v: number) => (v < -0.004 ? "text-rose-600 dark:text-rose-400" : "");

type Cell = string | number | null;
type ExportRow = { kind: PdfRowKind; cells: Cell[] };

/** Entries grouped as the legacy report: VAT business group › VAT rate › Sales / Purchases. */
type Group = { key: string; business: string; rate: string; side: "sales" | "purchases"; entries: VatEntry[]; net: number; vat: number };

function groupEntries(entries: VatEntry[]): Group[] {
  const map = new Map<string, Group>();
  for (const e of entries) {
    const key = `${e.business_group}|${e.rate_group}|${e.side}`;
    const g = map.get(key) ?? { key, business: e.business_group, rate: e.rate_group, side: e.side, entries: [], net: 0, vat: 0 };
    g.entries.push(e);
    g.net = r2(g.net + e.net);
    g.vat = r2(g.vat + e.vat);
    map.set(key, g);
  }
  const rateOrder = (r: string) => (r.startsWith("20%") ? 0 : r.startsWith("5%") ? 1 : r.startsWith("0%") ? 2 : 3);
  return [...map.values()].sort(
    (a, b) =>
      a.business.localeCompare(b.business) ||
      rateOrder(a.rate) - rateOrder(b.rate) ||
      a.rate.localeCompare(b.rate) ||
      (a.side === b.side ? 0 : a.side === "sales" ? -1 : 1),
  );
}

const actionBtn =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-900 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40";

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function VatReportPage() {
  const { slug } = useParams<{ slug: string }>();
  const companyName = useCompanyName();

  // Filters: the last full month by default (a VAT period)
  const lastMonth = subMonths(new Date(), 1);
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(lastMonth));
  const [toDate, setToDate] = useState<Date | undefined>(endOfMonth(lastMonth));
  const [includeOpenBefore, setIncludeOpenBefore] = useState(false);
  const [vatStatus, setVatStatus] = useState<VatStatusFilter>("open");

  const [loading, setLoading] = useState<View | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [result, setResult] = useState<VatReportResult | null>(null);
  const [view, setView] = useState<View>("summary");
  const [resultsOpen, setResultsOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const [submitOpen, setSubmitOpen] = useState(false);
  const [submittedOpen, setSubmittedOpen] = useState<null | "hmrc" | "other">(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hmrcNotice, setHmrcNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const { can, ready } = usePermissions();
  const canSubmit = can("vat_return.post");
  const canViewReturns = can("vat_return.view") || canSubmit;

  /* Back from the HMRC sign-in: say how it went, then tidy the address */
  const searchParams = useSearchParams();
  const router = useRouter();
  const hmrcParam = searchParams.get("hmrc");
  const hmrcMessage = searchParams.get("message");
  useEffect(() => {
    if (!hmrcParam) return;
    const ok = hmrcParam === "connected";
    const text = ok ? "Connected to HMRC. You can now submit VAT returns online." : `HMRC connection failed: ${hmrcMessage ?? "please try again."}`;
    router.replace(`/${slug}/reports/fin_vat_rep`);
    queueMicrotask(() => setHmrcNotice({ ok, text }));
  }, [hmrcParam, hmrcMessage, router, slug]);

  const fromText = fmtDate(result?.from ?? fromDate);
  const toText = fmtDate(result?.to ?? toDate);

  const run = async (next: View) => {
    if (!fromDate || !toDate) {
      setValidationError("Please choose the From and To dates.");
      return;
    }
    if (toDate < fromDate) {
      setValidationError("The To date is before the From date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);
    setLoading(next);
    try {
      const res = await fetch("/api/reports/vat-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromDate: format(fromDate, "yyyy-MM-dd"),
          toDate: format(toDate, "yyyy-MM-dd"),
          vatStatus,
          includeOpenBefore,
          view: next,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "The VAT report could not be produced.");
      setResult(json.data as VatReportResult);
      setView(next);
      setResultsOpen(true);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "The VAT report could not be produced.");
    } finally {
      setLoading(null);
    }
  };

  const clear = () => {
    setFromDate(startOfMonth(lastMonth));
    setToDate(endOfMonth(lastMonth));
    setIncludeOpenBefore(false);
    setVatStatus("open");
    setResult(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  /* ---------------- figures ---------------- */

  const entries = useMemo(() => (view === "open_before" ? (result?.open_before ?? []) : (result?.entries ?? [])), [result, view]);
  const groups = useMemo(() => groupEntries(entries), [entries]);
  const sideTotals = useMemo(() => {
    const t = { sales: { net: 0, vat: 0, n: 0 }, purchases: { net: 0, vat: 0, n: 0 } };
    for (const e of entries) {
      t[e.side].net = r2(t[e.side].net + e.net);
      t[e.side].vat = r2(t[e.side].vat + e.vat);
      t[e.side].n += 1;
    }
    return t;
  }, [entries]);

  const box = (n: number) => result?.boxes.find((b) => b.box === n)?.amount ?? 0;
  const cur = result?.currency ?? "GBP";
  const money = (v: number) => `${fmtNum(v)} ${cur}`;
  const net5 = box(5);

  const kpis = [
    { label: "VAT Due (Box 3)", value: money(box(3)), icon: "tabler:receipt-tax", aside: { text: `${sideTotals.sales.n} sales docs` } },
    { label: "VAT Reclaimed (Box 4)", value: money(box(4)), icon: "tabler:receipt-refund", aside: { text: `${sideTotals.purchases.n} purchase docs` } },
    {
      label: net5 >= 0 ? "Net VAT to Pay (Box 5)" : "Net VAT to Reclaim (Box 5)",
      value: money(Math.abs(net5)),
      icon: "tabler:scale",
      aside: { text: net5 >= 0 ? "to pay" : "to reclaim", tone: net5 >= 0 ? ("warn" as const) : ("good" as const) },
    },
    { label: "Sales excl. VAT (Box 6)", value: money(box(6)), icon: "tabler:chart-bar", aside: { text: `Purchases ${fmtNum(box(7))}` } },
  ];

  const subtitle = [
    companyName,
    view === "open_before" ? `Open entries before ${fromText}` : `From ${fromText} to ${toText}`,
    `VAT status: ${STATUS_LABEL[result?.status ?? vatStatus]}`,
    view !== "open_before" && result?.include_open_before ? `incl. open entries before ${fromText}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const fileBase = `VAT_Report_${view === "summary" ? "" : view === "detailed" ? "Detailed_" : "Open_Before_"}${(result?.from ?? "").replaceAll("-", "")}_${(result?.to ?? "").replaceAll("-", "")}`;

  /* ---------------- downloads ---------------- */

  const exportTable = () => {
    if (view === "summary") {
      return {
        headers: ["Box", "Description", `Amount (${cur})`],
        rows: (result?.boxes ?? []).map((b): ExportRow => ({ kind: b.box === 3 || b.box === 5 ? "subtotal" : "row", cells: [String(b.box), b.description, b.amount] })),
      };
    }
    const headers = ["Posting Date", "Document No.", "Document Type", "No.", "Name", `Amount (${cur})`, `VAT Amount (${cur})`, "Entry No.", "Posting Status"];
    const rows: ExportRow[] = [];
    for (const g of groups) {
      rows.push({ kind: "group", cells: [`${g.business} · ${g.rate} · ${g.side === "sales" ? "Sales" : "Purchases"}`] });
      for (const e of g.entries) {
        rows.push({ kind: "row", cells: [fmtDate(e.posting_date), e.document_no, e.document_type, e.party_code ?? "", e.party_name ?? "", e.net, e.vat, e.entry_no ?? "", e.status] });
      }
      rows.push({ kind: "subtotal", cells: ["Total", "", "", "", `${g.entries.length} document${g.entries.length === 1 ? "" : "s"}`, g.net, g.vat, "", ""] });
    }
    (["sales", "purchases"] as const).forEach((s) => {
      if (sideTotals[s].n) rows.push({ kind: "total", cells: [s === "sales" ? "Total Sales" : "Total Purchases", "", "", "", "", sideTotals[s].net, sideTotals[s].vat, "", ""] });
    });
    return { headers, rows };
  };

  const exportExcel = () => {
    if (!result) return;
    const t = exportTable();
    const aoa: Cell[][] = [[VIEW_TITLE[view]], [subtitle], [], t.headers, ...t.rows.map((r) => (r.kind === "group" ? [r.cells[0]] : r.cells))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = t.headers.map((h, i) => ({ wch: view === "summary" ? (i === 1 ? 56 : 14) : i === 4 ? 32 : Math.max(12, h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, view === "summary" ? "VAT Return" : "VAT Entries");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportCsv = () => {
    if (!result) return;
    const t = exportTable();
    const esc = (v: Cell) => {
      const s = v === null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [t.headers, ...t.rows.map((r) => r.cells)].map((r) => r.map(esc).join(","));
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileBase}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = async () => {
    if (!result) return;
    const t = exportTable();
    try {
      setPdfBusy(true);
      const amountCols = view === "summary" ? [2] : [5, 6];
      await downloadTablePdf(
        {
          title: VIEW_TITLE[view],
          subtitle,
          figures: kpis.map((k) => ({ label: k.label, value: k.value })),
          columns: t.headers.map((h, i) => ({
            header: h,
            width: view === "summary" ? [0.5, 5, 1.4][i] : [1, 1.1, 1.3, 0.9, 2.2, 1.2, 1.1, 0.8, 0.9][i],
            align: amountCols.includes(i) ? "right" : view === "summary" && i === 0 ? "center" : "left",
          })),
          rows: t.rows.map((r) => ({
            kind: r.kind,
            cells: r.cells.map((c, i) => (c === null ? "" : typeof c === "number" && amountCols.includes(i) ? fmtNum(c) : String(c))),
            red: r.cells.flatMap((c, i) => (typeof c === "number" && amountCols.includes(i) && c < -0.004 ? [i] : [])),
          })),
          note:
            view === "summary"
              ? "Figures from posted sales and purchase documents. Boxes 6 to 9 are submitted to HMRC in whole pounds."
              : "Amounts exclude VAT. Credit and debit notes show in brackets. Open entries are not yet in a submitted VAT return.",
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

  /* ---------------- render ---------------- */

  const fromLabel = fromDate ? format(fromDate, "dd/MM/yyyy") : "the From date";
  const noVatSetup = result && result.vat_accounts === 0;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs items={[{ label: "All Reports", href: `/${slug}/reports` }, { label: "VAT Report" }]} />

      <ReportHeroBar
        slug={slug}
        icon="tabler:receipt-tax"
        title="VAT Report"
        subtitle="UK VAT return (boxes 1–9) from posted sales and purchase documents."
        canExport={Boolean(result)}
        onExcel={exportExcel}
        onCsv={exportCsv}
      />

      <FilterCard showMore={false} onToggleMore={() => {}} validationError={validationError} loading={loading === "summary"} onClear={clear} onGenerate={() => void run("summary")}>
        <Field label="Date From" required>
          <DatePicker value={fromDate} onChange={setFromDate} className={rkInput} />
        </Field>
        <Field label="Date To" required>
          <DatePicker value={toDate} onChange={setToDate} className={rkInput} />
        </Field>
        <Field label="Include VAT Status">
          <Segmented
            value={vatStatus}
            onChange={setVatStatus}
            options={[
              { value: "open", label: "Open" },
              { value: "closed", label: "Closed" },
              { value: "all", label: "Open & Closed" },
            ]}
          />
        </Field>
        <Field label="Earlier entries">
          <label className="flex h-9 items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-700"
              checked={includeOpenBefore}
              onChange={(e) => setIncludeOpenBefore(e.target.checked)}
            />
            Include all open entries before <span className="font-semibold">{fromLabel}</span>
          </label>
        </Field>
        <div className="sm:col-span-2 xl:col-span-4">
          <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">VAT actions</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={actionBtn} disabled={Boolean(loading)} onClick={() => void run("detailed")}>
              <Icon icon={loading === "detailed" ? "tabler:loader-2" : "tabler:list-details"} className={`h-4 w-4 ${loading === "detailed" ? "animate-spin" : ""}`} />
              Detailed VAT Report
            </button>
            <button type="button" className={actionBtn} disabled={Boolean(loading)} onClick={() => void run("open_before")}>
              <Icon icon={loading === "open_before" ? "tabler:loader-2" : "tabler:history"} className={`h-4 w-4 ${loading === "open_before" ? "animate-spin" : ""}`} />
              Open Entries Before Date From
            </button>
            <button type="button" className={actionBtn} disabled={!ready || !canViewReturns} onClick={() => setSubmittedOpen("hmrc")}>
              <Icon icon="tabler:building-bank" className="h-4 w-4" />
              View Submitted VAT Returns
            </button>
            <button type="button" className={actionBtn} disabled={!ready || !canViewReturns} onClick={() => setSubmittedOpen("other")}>
              <Icon icon="tabler:files" className="h-4 w-4" />
              View Submitted VAT Returns Through Other Means
            </button>
            <button
              type="button"
              disabled={!ready || !canSubmit}
              title={ready && !canSubmit ? "You don't have permission to submit VAT returns" : undefined}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => {
                if (!fromDate || !toDate) {
                  setValidationError("Please choose the From and To dates.");
                  return;
                }
                setSubmitOpen(true);
              }}
            >
              <Icon icon="tabler:send" className="h-4 w-4" />
              Submit VAT Return
            </button>
            <button type="button" className={actionBtn} disabled={!ready || !canSubmit} onClick={() => setSettingsOpen(true)}>
              <Icon icon="tabler:settings" className="h-4 w-4" />
              VAT Return Settings
            </button>
          </div>
        </div>
      </FilterCard>

      <ErrorBanner message={loadError} />
      {hmrcNotice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            hmrcNotice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          <span className="flex items-center gap-2">
            <Icon icon={hmrcNotice.ok ? "tabler:circle-check" : "tabler:alert-circle"} className="h-5 w-5 shrink-0" />
            {hmrcNotice.text}
          </span>
          <button type="button" aria-label="Dismiss" onClick={() => setHmrcNotice(null)}>
            <Icon icon="tabler:x" className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading ? (
        <ReportLoading text="Reading posted VAT entries..." />
      ) : !result ? (
        <ReportEmpty
          title="Set your filters and generate the report."
          hint="Results open in a pop-up with PDF and Excel downloads. Use Detailed VAT Report for every document behind the boxes."
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon="tabler:report-analytics" className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{VIEW_TITLE[view]} is ready</p>
              <p className="text-xs text-slate-500">
                {fmtDate(result.from)} – {fmtDate(result.to)} · Net VAT {net5 >= 0 ? "to pay" : "to reclaim"} {money(Math.abs(net5))} · {result.entries.length} documents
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

      {/* ---------------- results ---------------- */}
      <ReportResultsModal
        open={resultsOpen && Boolean(result)}
        icon="tabler:receipt-tax"
        title={VIEW_TITLE[view]}
        subtitle={subtitle}
        onClose={() => setResultsOpen(false)}
        onPdf={() => void exportPdf()}
        onExcel={exportExcel}
        pdfBusy={pdfBusy}
        toolbar={
          <div className="w-full max-w-xl">
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: "summary", label: "VAT Return" },
                { value: "detailed", label: "Detailed" },
                { value: "open_before", label: "Open Before" },
              ]}
            />
          </div>
        }
      >
        {noVatSetup && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <Icon icon="tabler:alert-triangle" className="mt-0.5 h-5 w-5 shrink-0" />
            No VAT accounts are set in the VAT posting setup or the sales / purchase posting groups, so no VAT can be found. Set them in Setup and post again.
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((k, i) => (
            <KpiCard key={k.label} tone={KPI_TONE_ORDER[i % KPI_TONE_ORDER.length]} icon={k.icon} label={k.label} value={k.value} aside={k.aside} />
          ))}
        </div>

        <section className={`${rkCard} overflow-hidden`}>
          {view === "summary" ? (
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-emerald-800 text-white dark:bg-emerald-900">
                  <th className="w-24 px-3 py-3 pl-5 font-semibold">Box</th>
                  <th className="px-3 py-3 font-semibold">Description</th>
                  <th className="px-3 py-3 pr-5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                {result?.boxes.map((b) => (
                  <tr
                    key={b.box}
                    className={
                      b.box === 5
                        ? "bg-emerald-100/70 text-[14px] font-extrabold text-slate-900 dark:bg-emerald-950/40 dark:text-white"
                        : b.box === 3
                          ? "bg-slate-50 font-bold dark:bg-slate-900/40"
                          : "transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20"
                    }
                  >
                    <td className="px-3 py-2.5 pl-5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                        {b.box}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{b.description}</td>
                    <td className={`whitespace-nowrap px-3 py-2.5 pr-5 text-right tabular-nums ${neg(b.amount)}`}>{money(b.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : entries.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">
              {view === "open_before" ? `No open VAT entries before ${fromText}.` : "No VAT entries for these filters."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] border-collapse text-left text-[13px]">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-emerald-800 text-white dark:bg-emerald-900">
                    {["Posting Date", "Document No.", "Document Type", "No.", "Name"].map((h, i) => (
                      <th key={h} className={`px-3 py-3 font-semibold ${i === 0 ? "pl-5" : ""}`}>
                        {h}
                      </th>
                    ))}
                    <th className="px-3 py-3 text-right font-semibold">Amount</th>
                    <th className="px-3 py-3 text-right font-semibold">VAT Amount</th>
                    <th className="px-3 py-3 text-right font-semibold">Entry No.</th>
                    <th className="px-3 py-3 pr-5 font-semibold">Posting Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                  {groups.map((g) => (
                    <Fragment key={g.key}>
                      <tr className="bg-emerald-50/80 dark:bg-emerald-950/30">
                        <td colSpan={9} className="px-3 py-2.5 pl-5">
                          <div className="flex flex-wrap items-center gap-2 font-bold">
                            <Icon icon={g.side === "sales" ? "tabler:arrow-up-right" : "tabler:arrow-down-left"} className="h-4 w-4 text-emerald-700" />
                            <span className="text-emerald-900 dark:text-emerald-300">{g.business}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-900 dark:text-white">{g.rate}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-700 dark:text-slate-300">{g.side === "sales" ? "Sales" : "Purchases"}</span>
                            <span className="text-xs font-normal text-slate-500">
                              {g.entries.length} document{g.entries.length === 1 ? "" : "s"}
                            </span>
                          </div>
                        </td>
                      </tr>
                      {g.entries.map((e) => (
                        <tr key={e.id} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                          <td className="whitespace-nowrap px-3 py-2 pl-8">{fmtDate(e.posting_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{e.document_no}</td>
                          <td className="whitespace-nowrap px-3 py-2">{e.document_type}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{e.party_code ?? "—"}</td>
                          <td className="min-w-[200px] px-3 py-2">{e.party_name ?? "—"}</td>
                          <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${neg(e.net)}`}>{money(e.net)}</td>
                          <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${neg(e.vat)}`}>{money(e.vat)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs text-slate-500">{e.entry_no ?? "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2 pr-5">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                                e.status === "Open" ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                              }`}
                            >
                              {e.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t border-slate-200 bg-slate-50/70 font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900/40 dark:text-white">
                        <td colSpan={5} className="px-3 py-2.5 pl-8">
                          Total {g.rate} · {g.side === "sales" ? "Sales" : "Purchases"}
                        </td>
                        <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${neg(g.net)}`}>{money(g.net)}</td>
                        <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${neg(g.vat)}`}>{money(g.vat)}</td>
                        <td colSpan={2} />
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
                <tfoot>
                  {(["sales", "purchases"] as const).map((s, i) => (
                    <tr
                      key={s}
                      className={`text-[14px] font-extrabold text-slate-900 dark:text-white ${
                        i === 0 ? "border-t-2 border-emerald-200 bg-emerald-100/70 dark:border-emerald-900 dark:bg-emerald-950/40" : "bg-emerald-100/40 dark:bg-emerald-950/20"
                      }`}
                    >
                      <td colSpan={5} className="px-3 py-3 pl-5">
                        Total {s === "sales" ? "Sales" : "Purchases"} ({sideTotals[s].n})
                      </td>
                      <td className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${neg(sideTotals[s].net)}`}>{money(sideTotals[s].net)}</td>
                      <td className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${neg(sideTotals[s].vat)}`}>{money(sideTotals[s].vat)}</td>
                      <td colSpan={2} />
                    </tr>
                  ))}
                </tfoot>
              </table>
            </div>
          )}
          <p className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            {view === "summary"
              ? "From posted sales invoices, credit notes, purchase invoices, debit notes and journals that used a VAT account. Boxes 6–9 are submitted in whole pounds."
              : "Amounts exclude VAT; credit and debit notes show in brackets. Open entries are not yet in a submitted VAT return."}
            {companyName ? ` · ${companyName}` : ""}
          </p>
        </section>
      </ReportResultsModal>

      {/* ---------------- VAT returns ---------------- */}
      {submitOpen && fromDate && toDate && (
        <VatSubmitDialog
          open
          from={format(fromDate, "yyyy-MM-dd")}
          to={format(toDate, "yyyy-MM-dd")}
          includeOpenBefore={includeOpenBefore}
          onClose={() => setSubmitOpen(false)}
          onOpenSettings={() => {
            setSubmitOpen(false);
            setSettingsOpen(true);
          }}
          onSubmitted={() => {
            // Its entries are closed now: the figures on screen are out of date
            setResult(null);
            setResultsOpen(false);
          }}
        />
      )}
      {submittedOpen && <VatReturnsDialog method={submittedOpen} onClose={() => setSubmittedOpen(null)} canCancel={canSubmit} />}
      <VatSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onChanged={() => {}} />
    </div>
  );
}
