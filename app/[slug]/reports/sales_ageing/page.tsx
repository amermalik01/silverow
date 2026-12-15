// app/[slug]/reports/sales_ageing/page.tsx
// Customer Ageing Report. Results open in a pop-up with Download PDF / Excel.
// Summary: one row per customer. Detailed: the same layout, with each customer's open
// documents placed in their age column and a customer total under them.

"use client";

import { Fragment, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { differenceInCalendarDays, format, startOfDay } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import CustomerLookupModal, {
  CustomerLookupItem,
} from "@/app/components/shared/modals/CustomerLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { ReportResultsModal } from "@/app/components/reports/ReportResultsModal";
import { downloadTablePdf, type PdfRowKind } from "@/lib/reports/pdf-table";
import {
  ErrorBanner,
  Field,
  FilterCard,
  LookupField,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
  docLabel,
  fmtDate,
  rkCard,
  rkInput,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type SummaryRow = {
  vendor_id: string;
  vendor_no: string;
  vendor_name: string;
  currency_code: string;
  total: number;
  total_fcy: number;
  /** GBP (LCY) buckets */
  b0_30: number;
  b31_60: number;
  b61_90: number;
  b91_120: number;
  b_over_120: number;
  fcy_b0_30: number;
  fcy_b31_60: number;
  fcy_b61_90: number;
  fcy_b91_120: number;
  fcy_b_over_120: number;
};

type DetailedEntry = {
  id: string;
  posting_date: string;
  due_date: string | null;
  document_type: string;
  document_no: string;
  description: string;
  currency_code: string;
  outstanding_fcy: number;
  outstanding_lcy: number;
  running_balance_fcy: number;
};

type DetailedGroup = {
  vendor_id: string;
  customer_id?: string;
  vendor_no: string;
  vendor_name: string;
  currency_code: string;
  total_fcy: number;
  total_lcy: number;
  entries: DetailedEntry[];
};

type ReportMode = "Summary" | "Detailed";
type Generated = { mode: ReportMode; asOf: Date };
type DisplayMode = "both" | "original" | "gbp";

type BucketKey = "b0_30" | "b31_60" | "b61_90" | "b91_120" | "b_over_120";

/** One open document in the detailed view, as an amount customers owe (positive). */
type DocLine = {
  id: string;
  posting_date: string;
  due_date: string | null;
  document_type: string;
  document_no: string;
  currency_code: string;
  fcy: number;
  lcy: number;
  age: number;
  bucket: BucketKey;
};

/** A customer in one currency, with its documents (detailed) and its bucket totals. */
type CustomerBlock = { key: string; row: SummaryRow; docs: DocLine[] };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const BASE_CODE = "GBP";

const BUCKET_KEYS: BucketKey[] = ["b0_30", "b31_60", "b61_90", "b91_120", "b_over_120"];
const FCY_KEY: Record<BucketKey, keyof SummaryRow> = {
  b0_30: "fcy_b0_30",
  b31_60: "fcy_b31_60",
  b61_90: "fcy_b61_90",
  b91_120: "fcy_b91_120",
  b_over_120: "fcy_b_over_120",
};
const BUCKET_HEADS = ["0–30 Days", "31–60 Days", "61–90 Days", "91–120 Days", "Over 120 Days"];

const NUMERIC_SUMMARY_KEYS = [
  "total", "total_fcy",
  "b0_30", "b31_60", "b61_90", "b91_120", "b_over_120",
  "fcy_b0_30", "fcy_b31_60", "fcy_b61_90", "fcy_b91_120", "fcy_b_over_120",
] as const;

/** The ageing API returns open invoices as negative amounts: show what customers owe as positive. */
function toReceivable(row: SummaryRow): SummaryRow {
  const out = { ...row } as Record<string, unknown>;
  NUMERIC_SUMMARY_KEYS.forEach((k) => {
    if (k in out) out[k] = -(Number(out[k]) || 0);
  });
  return out as SummaryRow;
}

/** Same age columns as the summary: days from the posting date to the "as at" date. */
function bucketOf(age: number): BucketKey {
  if (age <= 30) return "b0_30";
  if (age <= 60) return "b31_60";
  if (age <= 90) return "b61_90";
  if (age <= 120) return "b91_120";
  return "b_over_120";
}

function emptyRow(id: string, no: string, name: string, code: string): SummaryRow {
  return {
    vendor_id: id,
    vendor_no: no,
    vendor_name: name,
    currency_code: code,
    total: 0,
    total_fcy: 0,
    b0_30: 0,
    b31_60: 0,
    b61_90: 0,
    b91_120: 0,
    b_over_120: 0,
    fcy_b0_30: 0,
    fcy_b31_60: 0,
    fcy_b61_90: 0,
    fcy_b91_120: 0,
    fcy_b_over_120: 0,
  };
}

/** Money in a currency, negatives in brackets: £1,200.00 / (€350.00). */
function fmtCur(value: number | null | undefined, code: string) {
  const n = Number(value) || 0;
  let text: string;
  try {
    text = new Intl.NumberFormat("en-GB", { style: "currency", currency: code || BASE_CODE }).format(Math.abs(n));
  } catch {
    text = `${code} ${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return n < -0.004 ? `(${text})` : text;
}

/** Plain number for the PDF (the currency is in its own column): 1,200.00 / (350.00). */
function fmtNum(value: number) {
  const text = Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < -0.004 ? `(${text})` : text;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

type Totals = Record<"total" | BucketKey, number>;
const ZERO_TOTALS: Totals = { total: 0, b0_30: 0, b31_60: 0, b61_90: 0, b91_120: 0, b_over_120: 0 };

/** A row for the PDF and Excel downloads. */
type Cell = string | number | null;
type ExportRow = { kind: PdfRowKind; cells: Cell[] };

const neg = (v: number) => (v < -0.004 ? "text-rose-600 dark:text-rose-400" : "");

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CustomerAgeingReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [asOfDate, setAsOfDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [viewMode, setViewMode] = useState<ReportMode>("Summary");
  const [selectedCustomers, setSelectedCustomers] = useState<CustomerLookupItem[]>([]);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [currencyFilter, setCurrencyFilter] = useState("all");
  const [display, setDisplay] = useState<DisplayMode>("both");

  // Results
  const [summaryData, setSummaryData] = useState<SummaryRow[]>([]);
  const [detailedData, setDetailedData] = useState<DetailedGroup[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const handleGenerateReport = async () => {
    if (!asOfDate) {
      setValidationError("Please choose the 'As at' date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("asOfDate", format(asOfDate, "yyyy-MM-dd"));
      query.append("viewMode", viewMode);
      if (selectedCustomers.length > 0) query.append("customerIds", selectedCustomers.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/customer-ageing?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the customer ageing report.");

      const rows = Array.isArray(json.data) ? json.data : [];
      if (viewMode === "Summary") {
        setSummaryData((rows as SummaryRow[]).map(toReceivable));
        setDetailedData([]);
      } else {
        setDetailedData(rows as DetailedGroup[]);
        setSummaryData([]);
      }
      setGenerated({ mode: viewMode, asOf: asOfDate });
      setResultsOpen(rows.length > 0);
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setAsOfDate(startOfDay(new Date()));
    setViewMode("Summary");
    setSelectedCustomers([]);
    setCurrencyFilter("all");
    setDisplay("both");
    setSummaryData([]);
    setDetailedData([]);
    setGenerated(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  const mode = generated?.mode ?? viewMode;
  const asOfText = fmtDate(generated?.asOf);

  /* Detailed: documents per customer and currency, placed in their age column */
  const detailBlocks = useMemo<CustomerBlock[]>(() => {
    const asOf = startOfDay(generated?.asOf ?? new Date());
    const map = new Map<string, CustomerBlock>();
    detailedData.forEach((g) => {
      const id = g.vendor_id || g.customer_id || g.vendor_name;
      g.entries.forEach((e) => {
        const code = (e.currency_code || g.currency_code || BASE_CODE).toUpperCase();
        const key = `${id}-${code}`;
        const block = map.get(key) ?? { key, row: emptyRow(id, g.vendor_no, g.vendor_name, code), docs: [] };
        const posted = e.posting_date ? startOfDay(new Date(e.posting_date)) : asOf;
        const age = Math.max(0, differenceInCalendarDays(asOf, posted));
        const doc: DocLine = {
          id: e.id,
          posting_date: e.posting_date,
          due_date: e.due_date,
          document_type: e.document_type,
          document_no: e.document_no,
          currency_code: code,
          fcy: -(Number(e.outstanding_fcy) || 0),
          lcy: -(Number(e.outstanding_lcy) || 0),
          age,
          bucket: bucketOf(age),
        };
        block.docs.push(doc);
        const r = block.row as Record<string, unknown>;
        block.row.total += doc.lcy;
        block.row.total_fcy += doc.fcy;
        r[doc.bucket] = (Number(r[doc.bucket]) || 0) + doc.lcy;
        r[FCY_KEY[doc.bucket]] = (Number(r[FCY_KEY[doc.bucket]]) || 0) + doc.fcy;
        map.set(key, block);
      });
    });
    return [...map.values()];
  }, [detailedData, generated]);

  /* Rows behind the totals: summary rows, or the customer totals worked out from documents */
  const allRows = useMemo(() => (mode === "Summary" ? summaryData : detailBlocks.map((b) => b.row)), [mode, summaryData, detailBlocks]);
  const hasData = allRows.length > 0;

  const currencyCodes = useMemo(() => [...new Set(allRows.map((r) => r.currency_code))].sort(), [allRows]);
  const visibleRows = useMemo(
    () => allRows.filter((r) => currencyFilter === "all" || r.currency_code === currencyFilter),
    [allRows, currencyFilter],
  );
  const visibleBlocks = useMemo(
    () => detailBlocks.filter((b) => currencyFilter === "all" || b.row.currency_code === currencyFilter),
    [detailBlocks, currencyFilter],
  );

  const summaryCalc = useMemo(() => {
    const gbp: Totals = { ...ZERO_TOTALS };
    const byCurrency = new Map<string, { fcy: Totals; gbp: number }>();
    visibleRows.forEach((r) => {
      gbp.total += Number(r.total) || 0;
      BUCKET_KEYS.forEach((k) => (gbp[k] += Number(r[k]) || 0));
      const c = byCurrency.get(r.currency_code) ?? { fcy: { ...ZERO_TOTALS }, gbp: 0 };
      c.fcy.total += Number(r.total_fcy) || 0;
      BUCKET_KEYS.forEach((k) => (c.fcy[k] += Number(r[FCY_KEY[k]]) || 0));
      c.gbp += Number(r.total) || 0;
      byCurrency.set(r.currency_code, c);
    });
    const currencies = [...byCurrency.entries()]
      .sort(([a], [b]) => (a === BASE_CODE ? -1 : b === BASE_CODE ? 1 : a.localeCompare(b)))
      .map(([code, v]) => ({ code, ...v }));
    return { gbp, currencies };
  }, [visibleRows]);

  const customerCount = new Set(visibleRows.map((r) => r.vendor_id)).size;
  const docCount = visibleBlocks.reduce((s, b) => s + b.docs.length, 0);
  const over60 = summaryCalc.gbp.b61_90 + summaryCalc.gbp.b91_120 + summaryCalc.gbp.b_over_120;
  const pct = (v: number) => (summaryCalc.gbp.total > 0.004 ? `${Math.round((v / summaryCalc.gbp.total) * 100)}%` : "—");

  const kpiCards = [
    {
      label: "Total Receivables",
      amount: summaryCalc.gbp.total,
      value: fmtCur(summaryCalc.gbp.total, BASE_CODE),
      icon: "tabler:coins",
      aside: { text: `${customerCount} ${customerCount === 1 ? "customer" : "customers"}`, hint: mode === "Detailed" ? `${docCount} open documents` : undefined },
    },
    { label: "Current (0–30 Days)", amount: summaryCalc.gbp.b0_30, value: fmtCur(summaryCalc.gbp.b0_30, BASE_CODE), icon: "tabler:calendar", aside: { text: pct(summaryCalc.gbp.b0_30), hint: "of total", tone: "good" as const } },
    { label: "31–60 Days", amount: summaryCalc.gbp.b31_60, value: fmtCur(summaryCalc.gbp.b31_60, BASE_CODE), icon: "tabler:calendar-event", aside: { text: pct(summaryCalc.gbp.b31_60), hint: "of total", tone: "warn" as const } },
    { label: "Over 60 Days", amount: over60, value: fmtCur(over60, BASE_CODE), icon: "tabler:alert-triangle", aside: { text: pct(over60), hint: "of total", tone: "bad" as const } },
  ];

  /* ---------------- Downloads (PDF and Excel share one table) ---------------- */

  const showBoth = display === "both";
  const inGbp = display === "gbp";
  const amountHeads = ["Currency", "Total", ...BUCKET_HEADS.map((h) => h.replace("–", "-")), ...(showBoth ? [`${BASE_CODE} Equivalent`] : [])];

  /** Currency, total, buckets and GBP equivalent for one row of totals. */
  const amountCells = (code: string, fcy: Totals, gbpTotal: number, lcy?: Totals): Cell[] => {
    const src = inGbp && lcy ? lcy : fcy;
    return [inGbp ? BASE_CODE : code, round2(src.total), ...BUCKET_KEYS.map((k) => round2(src[k])), ...(showBoth ? [round2(gbpTotal)] : [])];
  };
  const rowTotals = (r: SummaryRow, lcy: boolean): Totals => ({
    total: lcy ? r.total : r.total_fcy,
    b0_30: Number(lcy ? r.b0_30 : r.fcy_b0_30) || 0,
    b31_60: Number(lcy ? r.b31_60 : r.fcy_b31_60) || 0,
    b61_90: Number(lcy ? r.b61_90 : r.fcy_b61_90) || 0,
    b91_120: Number(lcy ? r.b91_120 : r.fcy_b91_120) || 0,
    b_over_120: Number(lcy ? r.b_over_120 : r.fcy_b_over_120) || 0,
  });

  const exportTable = () => {
    const lead = mode === "Summary" ? ["Customer No.", "Customer Name"] : ["Document No.", "Type", "Posting Date", "Due Date"];
    const headers = [...lead, ...amountHeads];
    const pad = lead.length;
    const rows: ExportRow[] = [];

    if (mode === "Summary") {
      visibleRows.forEach((r) =>
        rows.push({ kind: "row", cells: [r.vendor_no, r.vendor_name, ...amountCells(r.currency_code, rowTotals(r, false), r.total, rowTotals(r, true))] }),
      );
    } else {
      visibleBlocks.forEach((b) => {
        rows.push({ kind: "group", cells: [`${b.row.vendor_no || "—"} · ${b.row.vendor_name} (${b.row.currency_code}) · ${b.docs.length} open ${b.docs.length === 1 ? "document" : "documents"}`] });
        b.docs.forEach((d) => {
          const fcy = { ...ZERO_TOTALS, total: d.fcy, [d.bucket]: d.fcy };
          const lcy = { ...ZERO_TOTALS, total: d.lcy, [d.bucket]: d.lcy };
          const cells = amountCells(d.currency_code, fcy, d.lcy, lcy).map((c, i) => (i >= 2 && i <= 6 && c === 0 ? null : c));
          rows.push({ kind: "row", cells: [d.document_no || "—", docLabel(d.document_type), fmtDate(d.posting_date), fmtDate(d.due_date), ...cells] });
        });
        rows.push({
          kind: "subtotal",
          cells: ["Customer Total", ...Array(pad - 1).fill(""), ...amountCells(b.row.currency_code, rowTotals(b.row, false), b.row.total, rowTotals(b.row, true))],
        });
      });
    }
    if (!inGbp) {
      summaryCalc.currencies.forEach((c) => rows.push({ kind: "total", cells: [`Total (${c.code})`, ...Array(pad - 1).fill(""), ...amountCells(c.code, c.fcy, c.gbp)] }));
    }
    rows.push({
      kind: "grand",
      cells: [`Grand Total (${BASE_CODE} Equivalent)`, ...Array(pad - 1).fill(""), ...amountCells(BASE_CODE, summaryCalc.gbp, summaryCalc.gbp.total, summaryCalc.gbp)].map((c, i) =>
        i === pad ? "–" : c,
      ),
    });
    return { headers, lead: pad, rows };
  };

  const subtitleText = [
    companyName,
    `As at ${asOfText}`,
    mode === "Detailed" ? "Detailed" : "Summary",
    currencyFilter === "all" ? "All currencies" : currencyFilter,
    display === "both" ? `Original currency + ${BASE_CODE} equivalent` : display === "gbp" ? `${BASE_CODE} equivalent` : "Original currency",
  ]
    .filter(Boolean)
    .join(" · ");
  const fileBase = `Customer_Ageing_${mode}_${generated ? format(generated.asOf, "yyyyMMdd") : format(new Date(), "yyyyMMdd")}`;

  const exportToExcel = () => {
    const t = exportTable();
    const aoa: Cell[][] = [
      [`Customer Ageing Report – ${mode}`],
      [subtitleText],
      [],
      t.headers,
      ...t.rows.map((r) => (r.kind === "group" ? [r.cells[0]] : r.cells)),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = t.headers.map((h, i) => ({ wch: i < t.lead ? (i === 1 && mode === "Summary" ? 34 : 16) : Math.max(13, h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, mode === "Summary" ? "Ageing Summary" : "Ageing Detailed");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportToPdf = async () => {
    const t = exportTable();
    try {
      setPdfBusy(true);
      const isAmount = (i: number) => i > t.lead;
      await downloadTablePdf(
        {
          title: `Customer Ageing Report – ${mode}`,
          subtitle: subtitleText,
          figures: kpiCards.map((k) => ({ label: k.label.replace("–", "-"), value: `${BASE_CODE} ${fmtNum(k.amount)}` })),
          columns: t.headers.map((h, i) => ({
            header: h,
            width: i < t.lead ? (mode === "Summary" ? (i === 1 ? 2.6 : 1.1) : i === 1 ? 1.1 : 1) : i === t.lead ? 0.7 : 1.15,
            align: isAmount(i) ? "right" : i === t.lead ? "center" : "left",
          })),
          rows: t.rows.map((r) => ({
            kind: r.kind,
            cells: r.cells.map((c) => (c === null ? "" : typeof c === "number" ? fmtNum(c) : c)),
            red: r.cells.flatMap((c, i) => (typeof c === "number" && c < -0.004 ? [i] : [])),
          })),
          note: `Ages run from the posting date to ${asOfText}. Amounts customers owe are positive; credit balances (overpayments or credit notes) show in brackets.`,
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

  /* ---------------- On-screen table pieces ---------------- */

  const colCount = 4 + BUCKET_KEYS.length + (showBoth ? 1 : 0);
  const lastPad = (i: number) => (!showBoth && i === BUCKET_KEYS.length - 1 ? "pr-5" : "");

  /** Total + age columns (+ GBP) for a row of totals in the chosen display. */
  const amountTds = (code: string, fcy: Totals, gbpTotal: number, lcy: Totals | undefined, cls: string, totalCls = "font-semibold") => {
    const src = inGbp && lcy ? lcy : fcy;
    const c = inGbp ? BASE_CODE : code;
    return (
      <>
        <td className={`whitespace-nowrap px-3 ${cls} text-right tabular-nums ${totalCls} ${neg(src.total)}`}>{fmtCur(src.total, c)}</td>
        {BUCKET_KEYS.map((k, i) => (
          <td key={k} className={`whitespace-nowrap px-3 ${cls} text-right tabular-nums ${neg(src[k])} ${lastPad(i)}`}>
            {fmtCur(src[k], c)}
          </td>
        ))}
        {showBoth && <td className={`whitespace-nowrap px-3 ${cls} pr-5 text-right tabular-nums font-semibold ${neg(gbpTotal)}`}>{fmtCur(gbpTotal, BASE_CODE)}</td>}
      </>
    );
  };

  const tableFoot = (
    <tfoot>
      {!inGbp &&
        summaryCalc.currencies.map((c, idx) => (
          <tr
            key={c.code}
            className={`text-slate-900 dark:text-white ${idx === 0 ? "border-t-2 border-slate-300 dark:border-slate-600" : "border-t border-slate-100 dark:border-slate-800"}`}
          >
            <td colSpan={2} className="px-3 py-2.5 pl-5 font-bold">
              Total ({c.code})
            </td>
            <td className="px-3 py-2.5">{c.code}</td>
            {amountTds(c.code, c.fcy, c.gbp, undefined, "py-2.5")}
          </tr>
        ))}
      <tr className="border-t-2 border-emerald-200 bg-emerald-100/70 text-[14px] font-extrabold text-slate-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-white">
        <td colSpan={2} className="px-3 py-3.5 pl-5">
          Grand Total ({BASE_CODE} Equivalent)
        </td>
        <td className="px-3 py-3.5 text-center">–</td>
        {amountTds(BASE_CODE, summaryCalc.gbp, summaryCalc.gbp.total, summaryCalc.gbp, "py-3.5", "")}
      </tr>
    </tfoot>
  );

  const tableHead = (first: string, second: string) => (
    <thead className="sticky top-0 z-10">
      <tr className="bg-emerald-800 text-white dark:bg-emerald-900">
        <th className="px-3 py-3 pl-5 font-semibold">{first}</th>
        <th className="px-3 py-3 font-semibold">{second}</th>
        <th className="px-3 py-3 font-semibold">Currency</th>
        <th className="px-3 py-3 text-right font-semibold">Total</th>
        {BUCKET_HEADS.map((h, i) => (
          <th key={h} className={`px-3 py-3 text-right font-semibold ${lastPad(i)}`}>
            {h}
          </th>
        ))}
        {showBoth && <th className="px-3 py-3 pr-5 text-right font-semibold">{BASE_CODE} Equivalent</th>}
      </tr>
    </thead>
  );

  const currencySelect = (
    <select value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} className={rkInput}>
      <option value="all">All</option>
      {[...new Set([...currencyCodes, ...(currencyFilter !== "all" ? [currencyFilter] : [])])].map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
  const displaySelect = (
    <select value={display} onChange={(e) => setDisplay(e.target.value as DisplayMode)} className={rkInput}>
      <option value="both">Original Currency + {BASE_CODE} Equivalent</option>
      <option value="original">Original Currency only</option>
      <option value="gbp">{BASE_CODE} Equivalent only</option>
    </select>
  );

  const emptyForCurrency = mode === "Summary" ? visibleRows.length === 0 : visibleBlocks.length === 0;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer Ageing Report" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:hourglass"
        title="Customer Ageing Report"
        subtitle="Outstanding customer balances grouped by age."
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
        <Field label="Customer(s)" wide>
          <LookupField
            value={selectedCustomers.map((s) => [s.customer_code, s.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All customers"
            count={selectedCustomers.length}
            onOpen={() => setCustomerModalOpen(true)}
            onClear={() => setSelectedCustomers([])}
          />
        </Field>
        <Field label="Report Type">
          <Segmented
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: "Summary", label: "Summary" },
              { value: "Detailed", label: "Detailed" },
            ]}
          />
        </Field>
        <Field label="Currency">{currencySelect}</Field>
        <Field label="Display" wide>
          {displaySelect}
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {loading ? (
        <ReportLoading text="Calculating aged balances..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No outstanding customer balances for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing outstanding as at ${asOfText}. Try another date or fewer customers.`
              : "Results open in a pop-up, with PDF and Excel downloads. Balances are split into 0–30, 31–60, 61–90, 91–120 and over 120 days."
          }
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon="tabler:report-analytics" className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Customer Ageing Report – {mode} is ready</p>
              <p className="text-xs text-slate-500">
                As at {asOfText} · {customerCount} {customerCount === 1 ? "customer" : "customers"} · Total receivables {fmtCur(summaryCalc.gbp.total, BASE_CODE)}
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
        icon="tabler:hourglass"
        title={`Customer Ageing Report – ${mode}`}
        subtitle={subtitleText}
        onClose={() => setResultsOpen(false)}
        onPdf={() => void exportToPdf()}
        onExcel={exportToExcel}
        pdfBusy={pdfBusy}
        toolbar={
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <p className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Currency</p>
              {currencySelect}
            </div>
            <div className="w-80 max-w-full">
              <p className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Display</p>
              {displaySelect}
            </div>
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
          {emptyForCurrency ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">No customers in {currencyFilter} for this date.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] border-collapse text-left text-[13px]">
                {mode === "Summary" ? tableHead("Customer No.", "Customer Name") : tableHead("Document No.", "Type · Posting · Due")}
                <tbody className="divide-y divide-slate-100 text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                  {mode === "Summary"
                    ? visibleRows.map((row) => (
                        <tr key={`${row.vendor_id}-${row.currency_code}`} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                          <td className="whitespace-nowrap px-3 py-2 pl-5 font-medium">{row.vendor_no}</td>
                          <td className="min-w-[200px] px-3 py-2">{row.vendor_name}</td>
                          <td className="px-3 py-2">{row.currency_code}</td>
                          {amountTds(row.currency_code, rowTotals(row, false), row.total, rowTotals(row, true), "py-2")}
                        </tr>
                      ))
                    : visibleBlocks.map((b) => (
                        <Fragment key={b.key}>
                          <tr className="bg-emerald-50/80 dark:bg-emerald-950/30">
                            <td colSpan={colCount} className="px-3 py-2.5 pl-5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Icon icon="tabler:user" className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                                <span className="font-mono font-bold text-emerald-800 dark:text-emerald-400">{b.row.vendor_no || "—"}</span>
                                <span className="font-bold text-slate-900 dark:text-white">{b.row.vendor_name}</span>
                                <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                                  {b.row.currency_code}
                                </span>
                                <span className="text-xs text-slate-500">
                                  {b.docs.length} open {b.docs.length === 1 ? "document" : "documents"}
                                </span>
                              </div>
                            </td>
                          </tr>
                          {b.docs.map((d) => {
                            const code = inGbp ? BASE_CODE : d.currency_code;
                            const amt = inGbp ? d.lcy : d.fcy;
                            return (
                              <tr key={d.id} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                                <td className="whitespace-nowrap px-3 py-2 pl-8 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{d.document_no || "—"}</td>
                                <td className="whitespace-nowrap px-3 py-2">
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    {docLabel(d.document_type)}
                                  </span>
                                  <span className="ml-2 text-xs">{fmtDate(d.posting_date)}</span>
                                  {d.due_date && <span className="ml-1.5 text-xs text-slate-500">· due {fmtDate(d.due_date)}</span>}
                                </td>
                                <td className="px-3 py-2">{d.currency_code}</td>
                                <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${neg(amt)}`}>{fmtCur(amt, code)}</td>
                                {BUCKET_KEYS.map((k, i) => (
                                  <td key={k} className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${lastPad(i)}`}>
                                    {d.bucket === k ? (
                                      <span className={neg(amt)} title={`${d.age} ${d.age === 1 ? "day" : "days"} old`}>
                                        {fmtCur(amt, code)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 dark:text-slate-700">–</span>
                                    )}
                                  </td>
                                ))}
                                {showBoth && <td className={`whitespace-nowrap px-3 py-2 pr-5 text-right tabular-nums ${neg(d.lcy)}`}>{fmtCur(d.lcy, BASE_CODE)}</td>}
                              </tr>
                            );
                          })}
                          <tr className="border-t border-slate-200 bg-slate-50/70 font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900/40 dark:text-white">
                            <td colSpan={2} className="px-3 py-2.5 pl-8">
                              Customer Total
                            </td>
                            <td className="px-3 py-2.5">{inGbp ? BASE_CODE : b.row.currency_code}</td>
                            {amountTds(b.row.currency_code, rowTotals(b.row, false), b.row.total, rowTotals(b.row, true), "py-2.5")}
                          </tr>
                        </Fragment>
                      ))}
                </tbody>
                {tableFoot}
              </table>
            </div>
          )}
          <p className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            As at {asOfText} · ages run from the posting date · amounts customers owe you are positive; credit balances (overpayments or credit notes) show in brackets.
            {companyName ? ` · ${companyName}` : ""}
          </p>
        </section>
      </ReportResultsModal>

      {customerModalOpen && (
        <CustomerLookupModal
          open={customerModalOpen}
          multiple={true}
          onClose={() => setCustomerModalOpen(false)}
          onSelectMultiple={(customers: CustomerLookupItem[]) => setSelectedCustomers(customers)}
        />
      )}
    </div>
  );
}
