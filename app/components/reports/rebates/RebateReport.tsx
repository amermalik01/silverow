// app/components/reports/rebates/RebateReport.tsx
// Reports › Customer Rebate and Supplier Rebate. Filters on the page; results open in a
// pop-up (same pattern as the ageing reports): summary cards, then party → agreement →
// invoice lines, with PDF / Excel downloads and one rebate statement per party.

"use client";

import { Fragment, useMemo, useState } from "react";
import { format, parseISO, startOfDay, startOfYear } from "date-fns";
import * as XLSX from "xlsx";
import { PDFDocument } from "pdf-lib";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { ReportResultsModal } from "@/app/components/reports/ReportResultsModal";
import CustomerLookupModal, { type CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import SupplierLookupModal, { type SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
import { buildTablePdf, downloadTablePdf, type PdfRow, type PdfTableOptions } from "@/lib/reports/pdf-table";
import { ErrorBanner, Field, FilterCard, LookupField, ReportEmpty, ReportHeroBar, ReportLoading, Segmented, fmtDate, rkCard, useCompanyName } from "@/app/components/reports/ReportKit";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PermissionCode } from "@/types/rbac";

type Side = "SALES" | "PURCHASE";
type Status = "EARNED" | "SETTLED" | "ALL";

type Line = {
  id: string;
  document_type: string;
  document_no: string;
  posting_date: string;
  item_code: string;
  item_name: string;
  quantity: number;
  line_value: number;
  rate: number | null;
  rebate: number;
  settled: number;
  outstanding: number;
  settled_document_no: string | null;
};
type Agreement = {
  rebate_id: string;
  rebate_no: string;
  name: string;
  status: string;
  start_date: string;
  end_date: string;
  applies_to: string;
  type_label: string;
  value_label: string;
  earned: number;
  settled: number;
  outstanding: number;
  lines: Line[];
};
type Party = { party_id: string; party_code: string; party_name: string; earned: number; settled: number; outstanding: number; agreements: Agreement[] };
type Result = {
  side: Side;
  from: string;
  to: string;
  status: Status;
  currencyCode: string;
  summary: { earned: number; settled: number; outstanding: number; activeAgreements: number; parties: number; lines: number };
  parties: Party[];
};
type Picked = { id: string; code?: string; name: string };

const TEXT: Record<Side, { title: string; party: string; plural: string; icon: string; subtitle: string; module: string; docs: string }> = {
  SALES: {
    title: "Customer Rebate Report",
    party: "Customer",
    plural: "Customers",
    icon: "tabler:user-dollar",
    subtitle: "Rebates earned by customers on posted sales invoices and credit notes.",
    module: "rpt_customer_rebate",
    docs: "sales invoices and credit notes",
  },
  PURCHASE: {
    title: "Supplier Rebate Report",
    party: "Supplier",
    plural: "Suppliers",
    icon: "tabler:truck-delivery",
    subtitle: "Rebates earned from suppliers on posted purchase invoices and debit notes.",
    module: "rpt_supplier_rebate",
    docs: "purchase invoices and debit notes",
  },
};

const DOC_LABELS: Record<string, string> = {
  SALES_INVOICE: "Invoice",
  SALES_CREDIT_NOTE: "Credit Note",
  PURCHASE_INVOICE: "Invoice",
  PURCHASE_DEBIT_NOTE: "Debit Note",
};

const HEADERS = ["Document", "Date", "Item", "Quantity", "Line Value", "Rate", "Rebate", "Settled", "Outstanding"];
const WIDTHS = [1.5, 1, 2.6, 0.9, 1.2, 0.8, 1.1, 1.1, 1.2];
const NUMERIC = [false, false, false, true, true, true, true, true, true];

const fmtNum = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtAmt = (n: number) => (Math.abs(n) < 0.005 ? "0.00" : n < 0 ? `(${fmtNum(-n)})` : fmtNum(n));
const fmtQty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const rateText = (r: number | null) => (r === null ? "Fixed" : `${Number(r.toFixed(4))}%`);
const partyTitle = (p: Party) => `${p.party_name}${p.party_code ? ` (${p.party_code})` : ""}`;
const agreementTitle = (a: Agreement) =>
  `${a.rebate_no || "Agreement"} – ${a.name} · ${a.applies_to} · ${a.type_label} ${a.value_label}${
    a.start_date ? ` · ${fmtDate(a.start_date)} – ${fmtDate(a.end_date)}` : ""
  }`;

/** One table row: kind, display cells and raw values (for Excel). */
type Row = { kind: "group" | "agreement" | "row" | "subtotal" | "total" | "grand"; cells: string[]; values: (string | number | null)[]; partyId?: string };

function lineRow(l: Line): Row {
  const values: (string | number | null)[] = [
    `${DOC_LABELS[l.document_type] ?? l.document_type} ${l.document_no}`.trim(),
    l.posting_date,
    [l.item_code, l.item_name].filter(Boolean).join(" – "),
    l.quantity,
    l.line_value,
    l.rate,
    l.rebate,
    l.settled,
    l.outstanding,
  ];
  return {
    kind: "row",
    values,
    cells: [String(values[0]), fmtDate(l.posting_date), String(values[2]), fmtQty(l.quantity), fmtAmt(l.line_value), rateText(l.rate), fmtAmt(l.rebate), fmtAmt(l.settled), fmtAmt(l.outstanding)],
  };
}

function totalRow(kind: Row["kind"], label: string, t: { earned: number; settled: number; outstanding: number }, lineValue: number): Row {
  return {
    kind,
    values: [label, null, null, null, lineValue, null, t.earned, t.settled, t.outstanding],
    cells: [label, "", "", "", fmtAmt(lineValue), "", fmtAmt(t.earned), fmtAmt(t.settled), fmtAmt(t.outstanding)],
  };
}

function partyRows(p: Party): Row[] {
  const rows: Row[] = [{ kind: "group", cells: [partyTitle(p)], values: [partyTitle(p)], partyId: p.party_id }];
  let partyValue = 0;
  for (const a of p.agreements) {
    rows.push({ kind: "agreement", cells: [agreementTitle(a)], values: [agreementTitle(a)], partyId: p.party_id });
    a.lines.forEach((l) => rows.push({ ...lineRow(l), partyId: p.party_id }));
    const value = a.lines.reduce((s, l) => s + l.line_value, 0);
    partyValue += value;
    rows.push({ ...totalRow("subtotal", `Total ${a.rebate_no || "agreement"}`, a, value), partyId: p.party_id });
  }
  rows.push({ ...totalRow("total", `Total ${p.party_name}`, p, partyValue), partyId: p.party_id });
  return rows;
}

function buildRows(result: Result): Row[] {
  const rows: Row[] = [];
  let value = 0;
  for (const p of result.parties) {
    rows.push(...partyRows(p));
    value += p.agreements.reduce((s, a) => s + a.lines.reduce((t, l) => t + l.line_value, 0), 0);
  }
  rows.push(totalRow("grand", "Grand Total", result.summary, value));
  return rows;
}

/** Rows as pdf-table rows (agreement headers drawn as group rows). */
const toPdfRows = (rows: Row[]): PdfRow[] =>
  rows.map((r) => ({
    kind: r.kind === "agreement" ? "group" : r.kind,
    cells: r.kind === "group" || r.kind === "agreement" ? [r.kind === "agreement" ? `   ${r.cells[0]}` : r.cells[0]] : r.cells,
    red: r.values.flatMap((v, i) => (NUMERIC[i] && typeof v === "number" && v < 0 ? [i] : [])),
  }));

export default function RebateReport({ slug, side }: { slug: string; side: Side }) {
  const t = TEXT[side];
  const companyName = useCompanyName();
  const { ready, can } = usePermissions();
  const allowed = !ready || can(`${t.module}.view` as PermissionCode);
  const canExport = ready && can(`${t.module}.export` as PermissionCode);

  const [from, setFrom] = useState<Date | undefined>(startOfYear(new Date()));
  const [to, setTo] = useState<Date | undefined>(startOfDay(new Date()));
  const [parties, setParties] = useState<Picked[]>([]);
  const [status, setStatus] = useState<Status>("ALL");
  const [lookupOpen, setLookupOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const money = useMemo(() => {
    let f: Intl.NumberFormat;
    try {
      f = new Intl.NumberFormat("en-GB", { style: "currency", currency: result?.currencyCode || "GBP" });
    } catch {
      f = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return (n: number) => f.format(n || 0);
  }, [result?.currencyCode]);

  const generate = async () => {
    if (!from || !to) {
      setValidationError("Please choose the From and To dates.");
      return;
    }
    if (from > to) {
      setValidationError("The From date must be on or before the To date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);
    try {
      setLoading(true);
      const res = await fetch("/api/reports/rebates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          side,
          from: format(from, "yyyy-MM-dd"),
          to: format(to, "yyyy-MM-dd"),
          partyIds: parties.map((p) => p.id),
          status,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error(`You don't have permission to run the ${t.title.toLowerCase()}. Ask your administrator.`);
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");
      const data = json as Result;
      setResult(data);
      setCollapsed({});
      setResultsOpen(data.parties.length > 0);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const clear = () => {
    setFrom(startOfYear(new Date()));
    setTo(startOfDay(new Date()));
    setParties([]);
    setStatus("ALL");
    setResult(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  const rows = useMemo(() => (result ? buildRows(result) : []), [result]);
  const hasData = Boolean(result && result.parties.length > 0);

  const statusText = status === "EARNED" ? "Outstanding only" : status === "SETTLED" ? "Settled only" : "";
  const periodText = result ? `${format(parseISO(result.from), "dd MMM yyyy")} – ${format(parseISO(result.to), "dd MMM yyyy")}` : "";
  const partyText = parties.length ? `${parties.length} ${parties.length === 1 ? t.party.toLowerCase() : t.plural.toLowerCase()}` : "";
  const subtitle = [companyName, periodText, partyText, statusText, result?.currencyCode].filter(Boolean).join(" · ");
  const fileBase = `${t.title.replace(/\s+/g, "_")}_${result ? result.to.replace(/-/g, "") : format(new Date(), "yyyyMMdd")}`;
  const note = `Rebates recorded when ${t.docs} were posted, in ${result?.currencyCode ?? "the base currency"}. Returns show as negative amounts. Outstanding = earned but not yet settled.`;

  const kpis = result
    ? [
        { label: "Earned", value: money(result.summary.earned), icon: "tabler:discount-check", aside: { text: `${result.summary.lines} lines` } },
        { label: "Settled", value: money(result.summary.settled), icon: "tabler:circle-check", aside: { text: "Paid / claimed", tone: "good" as const } },
        {
          label: "Outstanding",
          value: money(result.summary.outstanding),
          icon: "tabler:hourglass",
          aside: { text: result.summary.outstanding ? "To settle" : "Nothing due", tone: result.summary.outstanding ? ("warn" as const) : ("good" as const) },
        },
        { label: "Active Agreements", value: String(result.summary.activeAgreements), icon: "tabler:file-certificate", aside: { text: `${result.summary.parties} ${t.plural.toLowerCase()}` } },
      ]
    : [];

  /* ---------------- exports ---------------- */

  const exportExcel = () => {
    if (!result) return;
    const aoa: (string | number | null)[][] = [[t.title], [subtitle], [], HEADERS];
    rows.forEach((r) => {
      if (r.kind === "group" || r.kind === "agreement") aoa.push([r.cells[0]]);
      else aoa.push(r.values.map((v, i) => (i === 1 && v ? fmtDate(String(v)) : v)));
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    rows.forEach((r, i) => {
      if (r.kind === "group" || r.kind === "agreement") return;
      [4, 6, 7, 8].forEach((c) => {
        const ref = XLSX.utils.encode_cell({ r: 4 + i, c });
        if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00;(#,##0.00)";
      });
    });
    ws["!cols"] = HEADERS.map((h, i) => ({ wch: Math.max(12, Math.round(WIDTHS[i] * 14), h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, side === "SALES" ? "Customer Rebates" : "Supplier Rebates");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const pdfOptions = (title: string, sub: string, figures: { label: string; value: string }[], tableRows: Row[]): PdfTableOptions => ({
    title,
    subtitle: sub,
    figures,
    columns: HEADERS.map((h, i) => ({ header: h, width: WIDTHS[i], align: NUMERIC[i] ? "right" : "left" })),
    rows: toPdfRows(tableRows),
    note,
  });

  const exportPdf = async () => {
    if (!result) return;
    try {
      setBusy("pdf");
      await downloadTablePdf(pdfOptions(t.title, subtitle, kpis.map((k) => ({ label: k.label, value: k.value })), rows), fileBase);
    } catch (err) {
      console.error(err);
      setLoadError("The PDF could not be created. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  /** A rebate statement for one party (to send to them). */
  const statementOptions = (p: Party): PdfTableOptions => {
    const prows = partyRows(p).filter((r) => r.kind !== "group");
    return pdfOptions(
      `Rebate Statement – ${partyTitle(p)}`,
      [companyName, periodText, result?.currencyCode].filter(Boolean).join(" · "),
      [
        { label: "Earned", value: fmtAmt(p.earned) },
        { label: "Settled", value: fmtAmt(p.settled) },
        { label: "Outstanding", value: fmtAmt(p.outstanding) },
        { label: "Agreements", value: String(p.agreements.length) },
      ],
      prows,
    );
  };

  const downloadStatement = async (p: Party) => {
    try {
      setBusy(p.party_id);
      await downloadTablePdf(statementOptions(p), `Rebate_Statement_${(p.party_code || p.party_name).replace(/[^\w-]+/g, "_")}_${result?.to.replace(/-/g, "")}`);
    } catch (err) {
      console.error(err);
      setLoadError("The statement could not be created. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  /** One PDF holding a statement per party, each starting on a new page. */
  const downloadAllStatements = async () => {
    if (!result) return;
    try {
      setBusy("statements");
      const merged = await PDFDocument.create();
      for (const p of result.parties) {
        const doc = await PDFDocument.load(await buildTablePdf(statementOptions(p)));
        const pages = await merged.copyPages(doc, doc.getPageIndices());
        pages.forEach((page) => merged.addPage(page));
      }
      const bytes = await merged.save();
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `Rebate_Statements_${result.to.replace(/-/g, "")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      console.error(err);
      setLoadError("The statements could not be created. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  /* ---------------- render ---------------- */

  if (ready && !allowed) {
    return (
      <div className="w-full space-y-5">
        <Breadcrumbs items={[{ label: "All Reports", href: `/${slug}/reports` }, { label: t.title }]} />
        <ReportEmpty title={`You don't have access to the ${t.title.toLowerCase()}.`} hint={`Ask your administrator for the ${t.title} → View permission (Setup › Roles).`} />
      </div>
    );
  }

  const headCell = "bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60";
  const cell = "border-b border-slate-100 px-3 py-2 dark:border-slate-800";
  const partyById = new Map((result?.parties ?? []).map((p) => [p.party_id, p]));
  const smallBtn =
    "inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300";

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs items={[{ label: "All Reports", href: `/${slug}/reports` }, { label: t.title }]} />

      <ReportHeroBar slug={slug} icon={t.icon} title={t.title} subtitle={t.subtitle} canExport={hasData && canExport} onExcel={exportExcel} />

      <FilterCard showMore={false} onToggleMore={() => {}} validationError={validationError} loading={loading} onClear={clear} onGenerate={() => void generate()}>
        <Field label="From Date" required>
          <DatePicker value={from} onChange={setFrom} />
        </Field>
        <Field label="To Date" required>
          <DatePicker value={to} onChange={setTo} />
        </Field>
        <Field label={t.plural}>
          <LookupField
            value={parties.map((p) => [p.code, p.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder={`All ${t.plural.toLowerCase()}`}
            count={parties.length}
            onOpen={() => setLookupOpen(true)}
            onClear={() => setParties([])}
          />
        </Field>
        <Field label="Status">
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: "EARNED", label: "Earned" },
              { value: "SETTLED", label: "Settled" },
              { value: "ALL", label: "All" },
            ]}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {loading ? (
        <ReportLoading text={`Preparing the ${t.title}...`} />
      ) : !hasData ? (
        <ReportEmpty
          title={result ? "No rebates for these filters." : "Choose the dates, then generate the report."}
          hint={
            result
              ? `Rebates are recorded when ${t.docs} are posted. Use Recalculate on an agreement for documents posted before it was activated.`
              : "Results open in a pop-up, with PDF and Excel downloads and a rebate statement per party."
          }
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon={t.icon} className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{t.title} is ready</p>
              <p className="text-xs text-slate-500">
                {periodText} · {result?.summary.parties} {result?.summary.parties === 1 ? t.party.toLowerCase() : t.plural.toLowerCase()} · {result?.summary.lines} lines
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
        icon={t.icon}
        title={t.title}
        subtitle={subtitle}
        onClose={() => setResultsOpen(false)}
        onPdf={canExport ? () => void exportPdf() : undefined}
        onExcel={canExport ? exportExcel : undefined}
        pdfBusy={busy === "pdf"}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button type="button" onClick={() => void downloadAllStatements()} disabled={Boolean(busy)} className={smallBtn} title={`One rebate statement per ${t.party.toLowerCase()}, in one PDF`}>
                <Icon icon={busy === "statements" ? "tabler:loader-2" : "tabler:file-certificate"} className={`h-3.5 w-3.5 ${busy === "statements" ? "animate-spin" : ""}`} />
                All Statements
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <button type="button" onClick={() => setCollapsed({})} className={smallBtn}>
                <Icon icon="tabler:arrows-maximize" className="h-3.5 w-3.5" />
                Expand all
              </button>
              <button type="button" onClick={() => setCollapsed(Object.fromEntries((result?.parties ?? []).map((p) => [p.party_id, true])))} className={smallBtn}>
                <Icon icon="tabler:arrows-minimize" className="h-3.5 w-3.5" />
                Collapse all
              </button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((k, i) => (
            <KpiCard key={k.label} tone={KPI_TONE_ORDER[i % KPI_TONE_ORDER.length]} icon={k.icon} label={k.label} value={k.value} aside={k.aside} />
          ))}
        </div>

        <section className={`${rkCard} overflow-hidden`}>
          <div className="overflow-x-auto p-2">
            <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-left text-[13px]">
              <thead>
                <tr className="text-[12px] text-slate-900 dark:text-white">
                  {HEADERS.map((h, i) => (
                    <th key={h} className={`${headCell} ${NUMERIC[i] ? "text-right" : ""} ${i === 0 ? "rounded-l-lg pl-4" : ""} ${i === HEADERS.length - 1 ? "rounded-r-lg pr-4" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-slate-800 dark:text-slate-200">
                {rows.map((r, idx) => {
                  const hidden = r.partyId && collapsed[r.partyId] && r.kind !== "group" && r.kind !== "total";
                  if (hidden) return null;

                  if (r.kind === "group") {
                    const p = partyById.get(r.partyId as string);
                    const open = !collapsed[r.partyId as string];
                    return (
                      <Fragment key={idx}>
                        <tr>
                          <td colSpan={HEADERS.length} className="h-2" />
                        </tr>
                        <tr className="bg-emerald-50 text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                          <td colSpan={HEADERS.length} className="rounded-lg px-3 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setCollapsed((c) => ({ ...c, [r.partyId as string]: !c[r.partyId as string] }))}
                                aria-expanded={open}
                                className="inline-flex items-center gap-2 text-[14px] font-bold"
                              >
                                <Icon icon="tabler:chevron-down" className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />
                                {r.cells[0]}
                              </button>
                              <div className="flex items-center gap-3 text-[12px]">
                                {p && (
                                  <span className="tabular-nums text-slate-600 dark:text-slate-300">
                                    Outstanding <strong className="text-slate-900 dark:text-white">{money(p.outstanding)}</strong>
                                  </span>
                                )}
                                {p && canExport && (
                                  <button type="button" onClick={() => void downloadStatement(p)} disabled={Boolean(busy)} className={smallBtn} title="Download this party's rebate statement">
                                    <Icon icon={busy === p.party_id ? "tabler:loader-2" : "tabler:file-download"} className={`h-3.5 w-3.5 ${busy === p.party_id ? "animate-spin" : ""}`} />
                                    Statement
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      </Fragment>
                    );
                  }
                  if (r.kind === "agreement") {
                    return (
                      <tr key={idx}>
                        <td colSpan={HEADERS.length} className="border-b border-slate-100 px-3 py-2 pl-7 text-[12px] font-semibold text-emerald-800 dark:border-slate-800 dark:text-emerald-300">
                          <Icon icon="tabler:file-certificate" className="mr-1.5 inline h-4 w-4 align-[-3px]" />
                          {r.cells[0]}
                        </td>
                      </tr>
                    );
                  }
                  if (r.kind === "grand") {
                    return (
                      <Fragment key={idx}>
                        <tr>
                          <td colSpan={HEADERS.length} className="h-3" />
                        </tr>
                        <tr className="bg-emerald-900 text-[14px] font-bold text-white">
                          {r.cells.map((c, i) => (
                            <td
                              key={i}
                              className={`whitespace-nowrap px-3 py-3 ${NUMERIC[i] ? "text-right tabular-nums" : ""} ${i === 0 ? "rounded-l-lg pl-4" : ""} ${
                                i === HEADERS.length - 1 ? "rounded-r-lg pr-4" : ""
                              }`}
                            >
                              {c}
                            </td>
                          ))}
                        </tr>
                      </Fragment>
                    );
                  }
                  const strong = r.kind === "subtotal" || r.kind === "total";
                  return (
                    <tr
                      key={idx}
                      className={
                        r.kind === "total"
                          ? "bg-emerald-50/60 font-bold dark:bg-emerald-950/20"
                          : r.kind === "subtotal"
                            ? "bg-slate-50 font-semibold dark:bg-slate-900/40"
                            : "transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20"
                      }
                    >
                      {r.cells.map((c, i) => {
                        const v = r.values[i];
                        const neg = NUMERIC[i] && typeof v === "number" && v < 0;
                        return (
                          <td
                            key={i}
                            className={`${cell} ${NUMERIC[i] ? "whitespace-nowrap text-right tabular-nums" : ""} ${i === 0 ? (strong ? "pl-7" : "pl-10") : ""} ${neg ? "text-rose-600" : ""}`}
                          >
                            {c}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800">{note}</p>
        </section>
      </ReportResultsModal>

      {lookupOpen && side === "SALES" && (
        <CustomerLookupModal
          open
          multiple
          onClose={() => setLookupOpen(false)}
          onSelectMultiple={(list: CustomerLookupItem[]) => {
            setParties(list.map((c) => ({ id: c.id, code: c.customer_code, name: c.name })));
            setLookupOpen(false);
          }}
        />
      )}
      {lookupOpen && side === "PURCHASE" && (
        <SupplierLookupModal
          open
          multiple
          onClose={() => setLookupOpen(false)}
          onSelectMultiple={(list: SupplierLookupItem[]) => {
            setParties(list.map((s) => ({ id: s.id, code: s.supplier_code, name: s.name })));
            setLookupOpen(false);
          }}
        />
      )}
    </div>
  );
}
