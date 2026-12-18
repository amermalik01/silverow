// app/[slug]/reports/pur_remittance/page.tsx
//
// Remittance Advice: supplier payments made between two dates (optionally for chosen
// suppliers), each with the invoices and credits it settled. Results open in a pop-up with
// PDF / Excel downloads; each payment can also be downloaded on its own as a remittance
// advice to send to the supplier.

"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import SupplierLookupModal, { type SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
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
  LookupField,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  fmtDate,
  rkCard,
  rkInput,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Allocation = {
  document_type: string;
  document_no: string;
  supplier_invoice_no: string;
  document_date: string | null;
  due_date: string | null;
  document_amount: number;
  amount_paid: number;
  remaining: number;
};

type Payment = {
  id: string;
  supplier_id: string;
  supplier_no: string;
  supplier_name: string;
  supplier_email: string;
  payment_no: string;
  payment_date: string | null;
  reference: string;
  payment_method: string;
  description: string;
  currency_code: string;
  amount: number;
  amount_lcy: number;
  allocations: Allocation[];
  unallocated: number;
};

type SupplierGroup = {
  key: string;
  supplier_no: string;
  supplier_name: string;
  payments: Payment[];
  amount_lcy: number;
};

type Generated = { from: Date; to: Date; suppliers: SupplierLookupItem[] };

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtNum = (n: number) => {
  const s = Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < -0.004 ? `(${s})` : s;
};

const DOC_LABELS: Record<string, string> = {
  PURCHASE_INVOICE: "Invoice",
  INVOICE: "Invoice",
  CREDIT_MEMO: "Credit Memo",
  CREDIT_NOTE: "Credit Note",
  DEBIT_NOTE: "Debit Note",
  REFUND: "Refund",
  OPENING_BALANCE: "Opening Balance",
};
const docType = (t: string) =>
  DOC_LABELS[t] ?? (t ? t.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : "Document");

const methodLabel = (m: string) => (m ? m.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : "");

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function RemittanceAdviceReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [selectedSuppliers, setSelectedSuppliers] = useState<SupplierLookupItem[]>([]);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [baseCode, setBaseCode] = useState("GBP");

  // Results
  const [payments, setPayments] = useState<Payment[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => {
        const base = Array.isArray(list) ? (list as { code?: string; is_base?: boolean }[]).find((c) => c.is_base) : null;
        if (!cancelled && base?.code) setBaseCode(base.code.toUpperCase());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const money = useMemo(() => {
    const cache = new Map<string, Intl.NumberFormat>();
    return (n: number, code = baseCode) => {
      let f = cache.get(code);
      if (!f) {
        try {
          f = new Intl.NumberFormat("en-GB", { style: "currency", currency: code });
        } catch {
          f = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
        cache.set(code, f);
      }
      return n < -0.004 ? `(${f.format(Math.abs(n))})` : f.format(n || 0);
    };
  }, [baseCode]);

  const handleGenerateReport = async () => {
    if (!fromDate || !toDate) {
      setValidationError("Please choose both the Start and End dates.");
      return;
    }
    if (fromDate > toDate) {
      setValidationError("The Start date must be on or before the End date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);
    try {
      setLoading(true);
      const res = await fetch("/api/reports/remittance-advice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromDate: format(fromDate, "yyyy-MM-dd"),
          toDate: format(toDate, "yyyy-MM-dd"),
          supplierIds: selectedSuppliers.map((s) => s.id),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the remittance advice.");
      const list: Payment[] = Array.isArray(json.payments) ? json.payments : [];
      setPayments(list);
      setGenerated({ from: fromDate, to: toDate, suppliers: selectedSuppliers });
      setCollapsed({});
      setResultsOpen(list.length > 0);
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
    setSelectedSuppliers([]);
    setPayments([]);
    setGenerated(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  /* ---------------- Grouping ---------------- */

  const groups = useMemo<SupplierGroup[]>(() => {
    const map = new Map<string, SupplierGroup>();
    for (const p of payments) {
      const key = p.supplier_id || p.supplier_name;
      let g = map.get(key);
      if (!g) {
        g = { key, supplier_no: p.supplier_no, supplier_name: p.supplier_name || "Unknown supplier", payments: [], amount_lcy: 0 };
        map.set(key, g);
      }
      g.payments.push(p);
      g.amount_lcy = round2(g.amount_lcy + p.amount_lcy);
    }
    return Array.from(map.values()).sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));
  }, [payments]);

  const totals = useMemo(() => {
    const total = round2(payments.reduce((s, p) => s + p.amount_lcy, 0));
    const docs = payments.reduce((s, p) => s + p.allocations.length, 0);
    const unallocated = payments.filter((p) => p.unallocated > 0.004);
    const byCurrency = new Map<string, number>();
    payments.forEach((p) => byCurrency.set(p.currency_code, round2((byCurrency.get(p.currency_code) ?? 0) + p.amount)));
    return { total, docs, unallocatedCount: unallocated.length, byCurrency };
  }, [payments]);

  const hasData = Boolean(generated) && payments.length > 0;
  const periodText = generated ? `${format(generated.from, "dd MMM yyyy")} – ${format(generated.to, "dd MMM yyyy")}` : "";
  const supplierText =
    generated && generated.suppliers.length
      ? generated.suppliers.length === 1
        ? generated.suppliers[0].name
        : `${generated.suppliers.length} suppliers`
      : "All suppliers";
  const subtitleText = [companyName, periodText, supplierText].filter(Boolean).join(" · ");
  const fileBase = `Remittance_Advice_${generated ? `${format(generated.from, "yyyyMMdd")}_${format(generated.to, "yyyyMMdd")}` : format(new Date(), "yyyyMMdd")}`;
  const foreign = Array.from(totals.byCurrency.keys()).some((c) => c !== baseCode);

  /* ---------------- Exports ---------------- */

  const HEADERS = ["Document No.", "Supplier Invoice No.", "Type", "Document Date", "Due Date", "Currency", "Document Amount", "Amount Paid"];
  const WIDTHS = [1.2, 1.3, 0.9, 0.9, 0.9, 0.6, 1.1, 1.1];
  type Cell = string | number | null;

  /** Rows of one payment: its header line, the documents paid and any amount left on account. */
  const paymentRows = (p: Payment): { kind: PdfRow["kind"]; cells: Cell[] }[] => [
    {
      kind: "subtotal",
      cells: [
        `Payment ${p.payment_no}`,
        [p.reference, methodLabel(p.payment_method)].filter(Boolean).join(" · "),
        "Payment",
        fmtDate(p.payment_date),
        "",
        p.currency_code,
        null,
        p.amount,
      ],
    },
    ...p.allocations.map((a) => ({
      kind: "row" as const,
      cells: [a.document_no, a.supplier_invoice_no, docType(a.document_type), fmtDate(a.document_date), fmtDate(a.due_date), p.currency_code, a.document_amount, a.amount_paid],
    })),
    ...(p.unallocated > 0.004
      ? [{ kind: "row" as const, cells: ["On account (not allocated)", "", "", "", "", p.currency_code, null, p.unallocated] as Cell[] }]
      : []),
  ];

  const allRows = () => {
    const rows: { kind: PdfRow["kind"]; cells: Cell[] }[] = [];
    groups.forEach((g) => {
      rows.push({ kind: "group", cells: [`${g.supplier_no ? `${g.supplier_no} · ` : ""}${g.supplier_name} · ${g.payments.length} ${g.payments.length === 1 ? "payment" : "payments"}`] });
      g.payments.forEach((p) => rows.push(...paymentRows(p)));
      rows.push({ kind: "total", cells: [`Supplier Total (${baseCode})`, "", "", "", "", "", null, g.amount_lcy] });
    });
    rows.push({ kind: "grand", cells: [`Total Paid (${baseCode})`, "", "", "", "", "", null, totals.total] });
    return rows;
  };

  const toPdfRows = (rows: { kind: PdfRow["kind"]; cells: Cell[] }[]): PdfRow[] =>
    rows.map((r) => ({
      kind: r.kind,
      cells: r.cells.map((c) => (c === null ? "" : typeof c === "number" ? fmtNum(c) : c)),
      red: r.cells.flatMap((c, i) => (typeof c === "number" && c < -0.004 ? [i] : [])),
    }));

  const exportToExcel = () => {
    const rows = allRows();
    const aoa: Cell[][] = [["Remittance Advice"], [subtitleText], [], HEADERS, ...rows.map((r) => (r.kind === "group" ? [r.cells[0]] : r.cells))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    rows.forEach((r, i) => {
      [6, 7].forEach((c) => {
        const ref = XLSX.utils.encode_cell({ r: 4 + i, c });
        if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00;(#,##0.00)";
      });
    });
    ws["!cols"] = HEADERS.map((h, i) => ({ wch: i === 0 ? 30 : i === 1 ? 26 : Math.max(12, h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Remittance Advice");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportToPdf = async () => {
    try {
      setPdfBusy("all");
      await downloadTablePdf(
        {
          title: "Remittance Advice",
          subtitle: subtitleText,
          figures: [
            { label: "Total Paid", value: `${baseCode} ${fmtNum(totals.total)}` },
            { label: "Payments", value: String(payments.length) },
            { label: "Suppliers", value: String(groups.length) },
            { label: "Documents Paid", value: String(totals.docs) },
          ],
          columns: HEADERS.map((h, i) => ({ header: h, width: WIDTHS[i], align: i >= 6 ? "right" : "left" })),
          rows: toPdfRows(allRows()),
          note: "Supplier payments posted in the period with the documents each one settled. Credits used in a payment are shown in brackets.",
        },
        fileBase,
      );
    } catch (err) {
      console.error(err);
      setLoadError("The PDF could not be created. Please try again.");
    } finally {
      setPdfBusy(null);
    }
  };

  /** One payment as a remittance advice to send to the supplier. */
  const paymentPdf = async (p: Payment) => {
    try {
      setPdfBusy(p.id);
      await downloadTablePdf(
        {
          title: "Remittance Advice",
          subtitle: [companyName ? `From ${companyName}` : "", `To ${[p.supplier_no, p.supplier_name].filter(Boolean).join(" · ")}`].filter(Boolean).join("  ·  "),
          figures: [
            { label: "Payment No.", value: p.payment_no || "—" },
            { label: "Payment Date", value: fmtDate(p.payment_date) },
            { label: "Amount Paid", value: `${p.currency_code} ${fmtNum(p.amount)}` },
            { label: "Reference", value: p.reference || methodLabel(p.payment_method) || "—" },
          ],
          columns: HEADERS.map((h, i) => ({ header: h, width: WIDTHS[i], align: i >= 6 ? "right" : "left" })),
          rows: toPdfRows([
            ...paymentRows(p).slice(1),
            { kind: "grand", cells: [`Total Paid (${p.currency_code})`, "", "", "", "", "", null, p.amount] },
          ]),
          note: "This payment settles the documents listed above. Please contact us if anything does not match your records.",
        },
        `Remittance_${(p.supplier_no || p.supplier_name).replace(/[^\w-]+/g, "_")}_${p.payment_no.replace(/[^\w-]+/g, "_")}`,
      );
    } catch (err) {
      console.error(err);
      setLoadError("The PDF could not be created. Please try again.");
    } finally {
      setPdfBusy(null);
    }
  };

  /* ---------------- KPI cards ---------------- */

  const kpiCards = [
    { label: "Total Paid", value: money(totals.total), icon: "tabler:cash-banknote", aside: { text: periodText, hint: "" } },
    {
      label: "Payments",
      value: payments.length.toLocaleString("en-GB"),
      icon: "tabler:receipt",
      aside: { text: `${groups.length} ${groups.length === 1 ? "supplier" : "suppliers"}` },
    },
    {
      label: "Documents Paid",
      value: totals.docs.toLocaleString("en-GB"),
      icon: "tabler:file-check",
      aside: { text: "invoices & credits", tone: "good" as const },
    },
    {
      label: "Not Allocated",
      value: totals.unallocatedCount.toLocaleString("en-GB"),
      icon: "tabler:alert-circle",
      aside: {
        text: totals.unallocatedCount ? "payments on account" : "all allocated",
        tone: totals.unallocatedCount ? ("warn" as const) : ("good" as const),
      },
    },
  ];

  /* ---------------- On-screen table ---------------- */

  const amt = "whitespace-nowrap px-3 text-right tabular-nums";
  const cell = "border-b border-slate-100 py-2 dark:border-slate-800";
  const COLS = 8;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Remittance Advice" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:mail-dollar"
        title="Remittance Advice"
        subtitle="Supplier payments in a period and the invoices each one paid."
        canExport={hasData}
        onExcel={exportToExcel}
      />

      <FilterCard
        showMore={false}
        onToggleMore={() => {}}
        validationError={validationError}
        loading={loading}
        onClear={handleClearFilters}
        onGenerate={() => void handleGenerateReport()}
      >
        <Field label="Start Date" required>
          <DatePicker
            value={fromDate}
            onChange={(d) => {
              setFromDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="End Date" required>
          <DatePicker
            value={toDate}
            onChange={(d) => {
              setToDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Supplier(s)" wide>
          <LookupField
            value={selectedSuppliers.map((s) => [s.supplier_code, s.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All suppliers"
            count={selectedSuppliers.length}
            onOpen={() => setSupplierModalOpen(true)}
            onClear={() => setSelectedSuppliers([])}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {loading ? (
        <ReportLoading text="Collecting supplier payments..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No supplier payments in this period." : "Set your filters and generate the report."}
          hint={
            generated
              ? "Nothing was paid to the chosen suppliers between these dates. Try a wider period or more suppliers."
              : "Lists each supplier payment with the invoices it paid. Results open in a pop-up, with PDF and Excel downloads and a PDF per payment to send to the supplier."
          }
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon="tabler:report-analytics" className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Remittance Advice is ready</p>
              <p className="text-xs text-slate-500">
                {periodText} · {payments.length} {payments.length === 1 ? "payment" : "payments"} · {money(totals.total)}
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
        icon="tabler:mail-dollar"
        title="Remittance Advice"
        subtitle={subtitleText}
        onClose={() => setResultsOpen(false)}
        onPdf={() => void exportToPdf()}
        onExcel={exportToExcel}
        pdfBusy={pdfBusy === "all"}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-slate-500">
              Use <Icon icon="tabler:file-type-pdf" className="inline h-3.5 w-3.5 text-rose-600" /> on a payment to download its remittance advice for the supplier.
            </p>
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
                onClick={() => setCollapsed(Object.fromEntries(groups.map((g) => [g.key, true])))}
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
              aside={card.aside}
            />
          ))}
        </div>

        <section className={`${rkCard} overflow-hidden`}>
          <div className="overflow-x-auto p-2">
            <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-left text-[13px]">
              <thead>
                <tr className="text-[12px] text-slate-900 dark:text-white">
                  {HEADERS.map((h, i) => (
                    <th
                      key={h}
                      className={`bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60 ${i === 0 ? "rounded-l-lg pl-4" : ""} ${
                        i === HEADERS.length - 1 ? "rounded-r-lg pr-4" : ""
                      } ${i >= 6 ? "text-right" : ""}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-slate-800 dark:text-slate-200">
                {groups.map((g) => {
                  const isOpen = !collapsed[g.key];
                  return (
                    <Fragment key={g.key}>
                      <tr>
                        <td colSpan={COLS} className="h-2" />
                      </tr>
                      <tr className="bg-emerald-50 text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                        <td colSpan={COLS - 1} className="rounded-l-lg px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                            aria-expanded={isOpen}
                            className="inline-flex items-center gap-2 text-[14px] font-bold"
                          >
                            <Icon icon="tabler:chevron-down" className={`h-4 w-4 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                            {g.supplier_no && <span className="font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{g.supplier_no}</span>}
                            {g.supplier_name}
                            <span className="text-xs font-medium text-slate-500">
                              {g.payments.length} {g.payments.length === 1 ? "payment" : "payments"}
                            </span>
                          </button>
                        </td>
                        <td className={`${amt} rounded-r-lg py-2.5 pr-4 text-[14px] font-bold`}>{money(g.amount_lcy)}</td>
                      </tr>

                      {isOpen &&
                        g.payments.map((p) => (
                          <Fragment key={p.id}>
                            {/* Payment */}
                            <tr className="bg-slate-50/80 dark:bg-slate-900/40">
                              <td className={`${cell} px-3 pl-9 font-bold text-slate-900 dark:text-white`}>
                                <span className="inline-flex items-center gap-2">
                                  <Icon icon="tabler:cash-banknote" className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                                  {p.payment_no || "Payment"}
                                </span>
                              </td>
                              <td className={`${cell} px-3 text-slate-600 dark:text-slate-300`} title={p.description || undefined}>
                                {[p.reference, methodLabel(p.payment_method)].filter(Boolean).join(" · ") || <span className="text-slate-400">—</span>}
                              </td>
                              <td className={`${cell} px-3`}>
                                <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                                  Payment
                                </span>
                              </td>
                              <td className={`${cell} px-3 font-medium`}>{fmtDate(p.payment_date)}</td>
                              <td className={`${cell} px-3`}>
                                <button
                                  type="button"
                                  onClick={() => void paymentPdf(p)}
                                  disabled={pdfBusy !== null}
                                  title="Download this remittance advice (PDF) for the supplier"
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900 dark:bg-slate-900"
                                >
                                  <Icon
                                    icon={pdfBusy === p.id ? "tabler:loader-2" : "tabler:file-type-pdf"}
                                    className={`h-3.5 w-3.5 ${pdfBusy === p.id ? "animate-spin" : ""}`}
                                  />
                                  PDF
                                </button>
                              </td>
                              <td className={`${cell} px-3 font-semibold`}>{p.currency_code}</td>
                              <td className={`${cell} ${amt}`} />
                              <td className={`${cell} ${amt} pr-4 font-bold text-slate-900 dark:text-white`}>{money(p.amount, p.currency_code)}</td>
                            </tr>

                            {/* Documents paid */}
                            {p.allocations.map((a, i) => (
                              <tr key={`${p.id}-${a.document_no}-${i}`} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                                <td className={`${cell} px-3 pl-14 font-medium`}>{a.document_no || "—"}</td>
                                <td className={`${cell} px-3`}>{a.supplier_invoice_no || <span className="text-slate-400">—</span>}</td>
                                <td className={`${cell} px-3`}>{docType(a.document_type)}</td>
                                <td className={`${cell} px-3`}>{fmtDate(a.document_date)}</td>
                                <td className={`${cell} px-3`}>{fmtDate(a.due_date)}</td>
                                <td className={`${cell} px-3`}>{p.currency_code}</td>
                                <td className={`${cell} ${amt}`}>{fmtNum(a.document_amount)}</td>
                                <td className={`${cell} ${amt} pr-4 ${a.amount_paid < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>{fmtNum(a.amount_paid)}</td>
                              </tr>
                            ))}
                            {p.allocations.length === 0 && p.unallocated <= 0.004 && (
                              <tr>
                                <td colSpan={COLS} className={`${cell} px-3 pl-14 text-xs text-slate-500`}>
                                  No documents allocated.
                                </td>
                              </tr>
                            )}
                            {p.unallocated > 0.004 && (
                              <tr className="text-amber-800 dark:text-amber-300">
                                <td colSpan={5} className={`${cell} px-3 pl-14 italic`}>
                                  On account (not allocated to a document)
                                </td>
                                <td className={`${cell} px-3`}>{p.currency_code}</td>
                                <td className={`${cell} ${amt}`} />
                                <td className={`${cell} ${amt} pr-4 font-semibold`}>{fmtNum(p.unallocated)}</td>
                              </tr>
                            )}
                          </Fragment>
                        ))}
                    </Fragment>
                  );
                })}

                <tr>
                  <td colSpan={COLS} className="h-3" />
                </tr>
                {foreign &&
                  Array.from(totals.byCurrency.entries())
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([code, value]) => (
                      <tr key={code} className="text-[13px] font-semibold text-slate-700 dark:text-slate-300">
                        <td colSpan={COLS - 1} className="px-3 py-1.5 text-right">
                          Total paid in {code}
                        </td>
                        <td className={`${amt} py-1.5 pr-4`}>{money(value, code)}</td>
                      </tr>
                    ))}
                <tr className="bg-emerald-900 text-[15px] font-bold text-white">
                  <td colSpan={COLS - 1} className="rounded-l-lg px-3 py-3.5 pl-9">
                    Total Paid ({baseCode})
                  </td>
                  <td className={`${amt} rounded-r-lg py-3.5 pr-4`}>{money(totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800">
            Supplier payments posted between {periodText}, with the documents each one settled. Credits used in a payment are shown in brackets.
            {foreign ? ` ${baseCode} totals use each payment's exchange rate.` : ""}
          </p>
        </section>
      </ReportResultsModal>

      {supplierModalOpen && (
        <SupplierLookupModal
          open={supplierModalOpen}
          multiple={true}
          onClose={() => setSupplierModalOpen(false)}
          onSelectMultiple={(suppliers: SupplierLookupItem[]) => setSelectedSuppliers(suppliers)}
        />
      )}
    </div>
  );
}
