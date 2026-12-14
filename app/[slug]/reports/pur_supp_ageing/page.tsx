// app/[slug]/reports/pur_supp_ageing/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import SupplierLookupModal, {
  SupplierLookupItem,
} from "@/app/components/shared/modals/SupplierLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import {
  ErrorBanner,
  Field,
  FilterCard,
  GrandTotalPanel,
  GroupCard,
  KpiTiles,
  LookupField,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
  docLabel,
  fmtDate,
  fmtMoney,
  rkBody,
  rkCard,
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
  vendor_no: string;
  vendor_name: string;
  currency_code: string;
  total_fcy: number;
  total_lcy: number;
  entries: DetailedEntry[];
};

type Buckets = { total: number; b0_30: number; b31_60: number; b61_90: number; b91_120: number; b_over_120: number };

type SummaryTotals = {
  lcy?: Buckets;
  total_lcy?: number;
  currencies: Array<{ currency_code: string; total: number } & Partial<Omit<Buckets, "total">>>;
};

type ReportMode = "Summary" | "Detailed";

type Generated = { mode: ReportMode; asOf: Date };

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Summary view helpers                                                */
/* ------------------------------------------------------------------ */

type DisplayMode = "both" | "original" | "gbp";

const BASE_CODE = "GBP";

/** The ledger keeps payables as credit (negative) balances: show what is owed as positive. */
const NUMERIC_SUMMARY_KEYS = [
  "total", "total_fcy",
  "b0_30", "b31_60", "b61_90", "b91_120", "b_over_120",
  "fcy_b0_30", "fcy_b31_60", "fcy_b61_90", "fcy_b91_120", "fcy_b_over_120",
] as const;

function toPayable(row: SummaryRow): SummaryRow {
  const out = { ...row } as Record<string, unknown>;
  NUMERIC_SUMMARY_KEYS.forEach((k) => {
    if (k in out) out[k] = -(Number(out[k]) || 0);
  });
  return out as SummaryRow;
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

type Totals = { total: number; b0_30: number; b31_60: number; b61_90: number; b91_120: number; b_over_120: number };
const ZERO_TOTALS: Totals = { total: 0, b0_30: 0, b31_60: 0, b61_90: 0, b91_120: 0, b_over_120: 0 };
const BUCKET_KEYS = ["b0_30", "b31_60", "b61_90", "b91_120", "b_over_120"] as const;
const FCY_KEY: Record<(typeof BUCKET_KEYS)[number], keyof SummaryRow> = {
  b0_30: "fcy_b0_30",
  b31_60: "fcy_b31_60",
  b61_90: "fcy_b61_90",
  b91_120: "fcy_b91_120",
  b_over_120: "fcy_b_over_120",
};
const BUCKET_HEADS = ["0–30 Days", "31–60 Days", "61–90 Days", "91–120 Days", "Over 120 Days"];

function SummaryKpi({ label, value, icon, primary }: { label: string; value: string; icon: string; primary?: boolean }) {
  return (
    <div
      className={`flex items-center gap-4 rounded-2xl border px-5 py-4 ${
        primary
          ? "border-emerald-800 bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-sm"
          : "border-emerald-100 bg-emerald-50/70 text-slate-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-white"
      }`}
    >
      <Icon icon={icon} className={`h-8 w-8 shrink-0 ${primary ? "text-white" : "text-emerald-800 dark:text-emerald-300"}`} />
      <div className="min-w-0">
        <p className={`text-xs font-semibold ${primary ? "text-emerald-50" : "text-slate-700 dark:text-slate-300"}`}>{label}</p>
        <p className="truncate text-2xl font-extrabold tabular-nums tracking-tight">{value}</p>
      </div>
    </div>
  );
}

export default function SupplierAgeingReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [asOfDate, setAsOfDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [viewMode, setViewMode] = useState<ReportMode>("Summary");
  const [selectedSuppliers, setSelectedSuppliers] = useState<SupplierLookupItem[]>([]);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [currencyFilter, setCurrencyFilter] = useState("all");
  const [display, setDisplay] = useState<DisplayMode>("both");

  // Results
  const [summaryData, setSummaryData] = useState<SummaryRow[]>([]);
  const [detailedData, setDetailedData] = useState<DetailedGroup[]>([]);
  const [summaryTotals, setSummaryTotals] = useState<SummaryTotals | null>(null);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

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
      if (selectedSuppliers.length > 0) query.append("supplierIds", selectedSuppliers.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/supplier-ageing?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the supplier ageing report.");

      setSummaryTotals(json.summaryTotals || null);
      if (viewMode === "Summary") {
        setSummaryData(((json.data || []) as SummaryRow[]).map(toPayable));
        setDetailedData([]);
      } else {
        setDetailedData(json.data || []);
        setSummaryData([]);
      }
      setGenerated({ mode: viewMode, asOf: asOfDate });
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
    setViewMode("Summary");
    setSelectedSuppliers([]);
    setCurrencyFilter("all");
    setDisplay("both");
    setSummaryData([]);
    setDetailedData([]);
    setSummaryTotals(null);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const mode = generated?.mode ?? viewMode;
  const hasData = mode === "Summary" ? summaryData.length > 0 : detailedData.length > 0;
  const asOfText = fmtDate(generated?.asOf);

  /* Summary: rows for the chosen currency, totals per currency and in GBP */
  const currencyCodes = useMemo(
    () => [...new Set(summaryData.map((r) => r.currency_code))].sort(),
    [summaryData],
  );
  const visibleRows = useMemo(
    () => (currencyFilter === "all" ? summaryData : summaryData.filter((r) => r.currency_code === currencyFilter)),
    [summaryData, currencyFilter],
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

  /* LCY ageing profile (summary), or totals worked out from the documents (detailed) */
  const profile = useMemo(() => {
    if (summaryTotals?.lcy) return summaryTotals.lcy;
    return null;
  }, [summaryTotals]);

  const detailStats = useMemo(() => {
    const asOf = generated?.asOf ?? new Date();
    let overdue = 0;
    let docs = 0;
    detailedData.forEach((g) =>
      g.entries.forEach((e) => {
        docs += 1;
        if (e.due_date && new Date(e.due_date) < asOf) overdue += Number(e.outstanding_lcy || 0);
      }),
    );
    return { docs, overdue };
  }, [detailedData, generated]);

  const totalLcy = profile?.total ?? summaryTotals?.total_lcy ?? detailedData.reduce((s, g) => s + Number(g.total_lcy || 0), 0);

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();
    if (mode === "Summary") {
      const inGbp = display === "gbp";
      const rows: Record<string, string | number>[] = visibleRows.map((r) => ({
        "Supplier No": r.vendor_no,
        "Supplier Name": r.vendor_name,
        Currency: r.currency_code,
        Total: inGbp ? r.total : r.total_fcy,
        "0-30 Days": inGbp ? r.b0_30 : r.fcy_b0_30,
        "31-60 Days": inGbp ? r.b31_60 : r.fcy_b31_60,
        "61-90 Days": inGbp ? r.b61_90 : r.fcy_b61_90,
        "91-120 Days": inGbp ? r.b91_120 : r.fcy_b91_120,
        "Over 120 Days": inGbp ? r.b_over_120 : r.fcy_b_over_120,
        ...(display === "both" ? { "GBP Equivalent": r.total } : {}),
      }));
      rows.push({});
      if (!inGbp) {
        summaryCalc.currencies.forEach((c) =>
          rows.push({
            "Supplier No": `Total (${c.code})`,
            "Supplier Name": "",
            Currency: c.code,
            Total: c.fcy.total,
            "0-30 Days": c.fcy.b0_30,
            "31-60 Days": c.fcy.b31_60,
            "61-90 Days": c.fcy.b61_90,
            "91-120 Days": c.fcy.b91_120,
            "Over 120 Days": c.fcy.b_over_120,
            ...(display === "both" ? { "GBP Equivalent": c.gbp } : {}),
          }),
        );
      }
      rows.push({
        "Supplier No": `Grand Total (${BASE_CODE} Equivalent)`,
        "Supplier Name": "",
        Currency: BASE_CODE,
        Total: summaryCalc.gbp.total,
        "0-30 Days": summaryCalc.gbp.b0_30,
        "31-60 Days": summaryCalc.gbp.b31_60,
        "61-90 Days": summaryCalc.gbp.b61_90,
        "91-120 Days": summaryCalc.gbp.b91_120,
        "Over 120 Days": summaryCalc.gbp.b_over_120,
        ...(display === "both" ? { "GBP Equivalent": summaryCalc.gbp.total } : {}),
      });
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Ageing Summary");
    } else {
      const rows: Record<string, string | number>[] = [];
      detailedData.forEach((group) =>
        group.entries.forEach((e) =>
          rows.push({
            Supplier: `${group.vendor_name} (${group.vendor_no})`,
            "Posting Date": fmtDate(e.posting_date),
            "Document Type": docLabel(e.document_type),
            "Document No": e.document_no,
            Currency: e.currency_code,
            "Outstanding Amount": e.outstanding_fcy,
            "Outstanding Amount (LCY)": e.outstanding_lcy,
            "Due Date": fmtDate(e.due_date),
            Balance: e.running_balance_fcy,
          }),
        ),
      );
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Ageing Detailed");
    }
    XLSX.writeFile(workbook, `Supplier_Ageing_${mode}_${format(new Date(), "yyyyMMdd")}.xlsx`);
  };

  const kpis =
    mode === "Summary" && profile
      ? [
          { label: "Total Outstanding (LCY)", value: fmtMoney(profile.total), icon: "tabler:coins", tone: "emerald" as const },
          { label: "Current (0 – 30 days)", value: fmtMoney(profile.b0_30), icon: "tabler:clock-check", tone: "teal" as const },
          {
            label: "31 – 90 days",
            value: fmtMoney(Number(profile.b31_60 || 0) + Number(profile.b61_90 || 0)),
            icon: "tabler:clock-exclamation",
            tone: "amber" as const,
          },
          {
            label: "Over 90 days",
            value: fmtMoney(Number(profile.b91_120 || 0) + Number(profile.b_over_120 || 0)),
            icon: "tabler:alert-triangle",
            tone: "rose" as const,
          },
        ]
      : [
          { label: "Total Outstanding (LCY)", value: fmtMoney(totalLcy), icon: "tabler:coins", tone: "emerald" as const },
          {
            label: "Suppliers",
            value: (mode === "Summary" ? new Set(summaryData.map((r) => r.vendor_id)).size : detailedData.length).toLocaleString("en-GB"),
            icon: "tabler:building-store",
            tone: "teal" as const,
          },
          { label: "Open Documents", value: detailStats.docs.toLocaleString("en-GB"), icon: "tabler:file-invoice", tone: "amber" as const },
          { label: "Overdue (LCY)", value: fmtMoney(detailStats.overdue), icon: "tabler:alert-triangle", tone: "rose" as const },
        ];

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Supplier Ageing Report" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:hourglass"
        title="Supplier Ageing Report"
        subtitle="Outstanding supplier balances grouped by age."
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
        <Field label="Supplier(s)" wide>
          <LookupField
            value={selectedSuppliers.map((s) => [s.supplier_code, s.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All suppliers"
            count={selectedSuppliers.length}
            onOpen={() => setSupplierModalOpen(true)}
            onClear={() => setSelectedSuppliers([])}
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
        {viewMode === "Summary" && (
          <>
            <Field label="Currency">
              <select value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} className={rkInput}>
                <option value="all">All</option>
                {[...new Set([...currencyCodes, ...(currencyFilter !== "all" ? [currencyFilter] : [])])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Display" wide>
              <select value={display} onChange={(e) => setDisplay(e.target.value as DisplayMode)} className={rkInput}>
                <option value="both">Original Currency + {BASE_CODE} Equivalent</option>
                <option value="original">Original Currency only</option>
                <option value="gbp">{BASE_CODE} Equivalent only</option>
              </select>
            </Field>
          </>
        )}
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Supplier Ageing Report – {mode}</h1>
          <p className="text-sm">
            {companyName} · As at {asOfText}
          </p>
        </div>
      )}

      {hasData && mode === "Summary" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryKpi primary label="Total Payables" value={fmtCur(summaryCalc.gbp.total, BASE_CODE)} icon="tabler:coins" />
          <SummaryKpi label="Current (0–30 Days)" value={fmtCur(summaryCalc.gbp.b0_30, BASE_CODE)} icon="tabler:calendar" />
          <SummaryKpi label="31–60 Days" value={fmtCur(summaryCalc.gbp.b31_60, BASE_CODE)} icon="tabler:calendar-event" />
          <SummaryKpi
            label="Over 60 Days"
            value={fmtCur(summaryCalc.gbp.b61_90 + summaryCalc.gbp.b91_120 + summaryCalc.gbp.b_over_120, BASE_CODE)}
            icon="tabler:alert-triangle"
          />
        </div>
      ) : hasData ? (
        <KpiTiles items={kpis} />
      ) : null}

      {loading ? (
        <ReportLoading text="Calculating aged balances..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No outstanding supplier balances for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing outstanding as at ${asOfText}. Try another date or fewer suppliers.`
              : "Balances are split into 0–30, 31–60, 61–90, 91–120 and over 120 days."
          }
        />
      ) : mode === "Summary" ? (
        <section className={`${rkCard} overflow-hidden`}>
          {visibleRows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">No suppliers in {currencyFilter} for this date.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-emerald-800 text-white dark:bg-emerald-900">
                    <th className="px-3 py-3 pl-5 font-semibold">Supplier No.</th>
                    <th className="px-3 py-3 font-semibold">Supplier Name</th>
                    <th className="px-3 py-3 font-semibold">Currency</th>
                    <th className="px-3 py-3 text-right font-semibold">Total</th>
                    {BUCKET_HEADS.map((h, i) => (
                      <th
                        key={h}
                        className={`px-3 py-3 text-right font-semibold ${display !== "both" && i === BUCKET_HEADS.length - 1 ? "pr-5" : ""}`}
                      >
                        {h}
                      </th>
                    ))}
                    {display === "both" && <th className="px-3 py-3 pr-5 text-right font-semibold">{BASE_CODE} Equivalent</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                  {visibleRows.map((row) => {
                    const inGbp = display === "gbp";
                    const code = inGbp ? BASE_CODE : row.currency_code;
                    const amount = (k: (typeof BUCKET_KEYS)[number]) => (inGbp ? Number(row[k]) : Number(row[FCY_KEY[k]]));
                    const neg = (v: number) => (v < -0.004 ? "text-rose-600 dark:text-rose-400" : "");
                    const total = inGbp ? row.total : row.total_fcy;
                    return (
                      <tr key={`${row.vendor_id}-${row.currency_code}`} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                        <td className="whitespace-nowrap px-3 py-2 pl-5 font-medium">{row.vendor_no}</td>
                        <td className="min-w-[200px] px-3 py-2">{row.vendor_name}</td>
                        <td className="px-3 py-2">{row.currency_code}</td>
                        <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${neg(total)}`}>{fmtCur(total, code)}</td>
                        {BUCKET_KEYS.map((k, i) => (
                          <td
                            key={k}
                            className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${neg(amount(k))} ${
                              display !== "both" && i === BUCKET_KEYS.length - 1 ? "pr-5" : ""
                            }`}
                          >
                            {fmtCur(amount(k), code)}
                          </td>
                        ))}
                        {display === "both" && (
                          <td className={`whitespace-nowrap px-3 py-2 pr-5 text-right tabular-nums ${neg(row.total)}`}>
                            {fmtCur(row.total, BASE_CODE)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  {display !== "gbp" &&
                    summaryCalc.currencies.map((c, idx) => (
                      <tr
                        key={c.code}
                        className={`text-slate-900 dark:text-white ${idx === 0 ? "border-t-2 border-slate-300 dark:border-slate-600" : "border-t border-slate-100 dark:border-slate-800"}`}
                      >
                        <td colSpan={2} className="px-3 py-2.5 pl-5 font-bold">
                          Total ({c.code})
                        </td>
                        <td className="px-3 py-2.5">{c.code}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{fmtCur(c.fcy.total, c.code)}</td>
                        {BUCKET_KEYS.map((k, i) => (
                          <td
                            key={k}
                            className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${display !== "both" && i === BUCKET_KEYS.length - 1 ? "pr-5" : ""}`}
                          >
                            {fmtCur(c.fcy[k], c.code)}
                          </td>
                        ))}
                        {display === "both" && (
                          <td className="whitespace-nowrap px-3 py-2.5 pr-5 text-right font-semibold tabular-nums">{fmtCur(c.gbp, BASE_CODE)}</td>
                        )}
                      </tr>
                    ))}
                  <tr className="border-t-2 border-emerald-200 bg-emerald-100/70 text-[14px] font-extrabold text-slate-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-white">
                    <td colSpan={2} className="px-3 py-3.5 pl-5">
                      Grand Total ({BASE_CODE} Equivalent)
                    </td>
                    <td className="px-3 py-3.5 text-center">–</td>
                    <td className="whitespace-nowrap px-3 py-3.5 text-right tabular-nums">{fmtCur(summaryCalc.gbp.total, BASE_CODE)}</td>
                    {BUCKET_KEYS.map((k, i) => (
                      <td
                        key={k}
                        className={`whitespace-nowrap px-3 py-3.5 text-right tabular-nums ${display !== "both" && i === BUCKET_KEYS.length - 1 ? "pr-5" : ""}`}
                      >
                        {fmtCur(summaryCalc.gbp[k], BASE_CODE)}
                      </td>
                    ))}
                    {display === "both" && (
                      <td className="whitespace-nowrap px-3 py-3.5 pr-5 text-right tabular-nums">{fmtCur(summaryCalc.gbp.total, BASE_CODE)}</td>
                    )}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            As at {asOfText} · amounts owed to suppliers are positive; debit balances (overpaid or debit notes) show in brackets.
            {companyName ? ` · ${companyName}` : ""}
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          {detailedData.map((group) => {
            const key = `${group.vendor_id}-${group.currency_code}`;
            const isCollapsed = Boolean(collapsed[key]);
            return (
              <GroupCard
                key={key}
                icon="tabler:building-store"
                title={
                  <>
                    <span className="font-mono text-emerald-800 dark:text-emerald-400">{group.vendor_no}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    {group.vendor_name}
                  </>
                }
                subtitle={`As at ${asOfText} · ${group.entries.length} open ${group.entries.length === 1 ? "document" : "documents"}`}
                chips={[
                  { text: group.currency_code, tone: "teal" },
                  { text: `LCY ${fmtMoney(group.total_lcy)}`, tone: "amber" },
                  { text: `Balance ${fmtMoney(group.total_fcy)}`, tone: "solid" },
                ]}
                collapsed={isCollapsed}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>Posting Date</th>
                      <th className={rkTh}>Document Type</th>
                      <th className={rkTh}>Document No.</th>
                      <th className={rkTh}>Due Date</th>
                      <th className={`${rkTh} text-center`}>Cur.</th>
                      <th className={`${rkTh} text-right`}>Outstanding</th>
                      <th className={`${rkTh} ${rkHeadStrong} text-right`}>Outstanding (LCY)</th>
                      <th className={`${rkTh} pr-5 text-right`}>Balance</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {group.entries.map((e) => {
                      const daysOver =
                        e.due_date && generated
                          ? Math.floor((generated.asOf.getTime() - new Date(e.due_date).getTime()) / 86_400_000)
                          : 0;
                      return (
                        <tr key={e.id} className={rkRow}>
                          <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(e.posting_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {docLabel(e.document_type)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                            {e.document_no || "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {fmtDate(e.due_date)}
                            {daysOver > 0 && (
                              <span
                                className={`ml-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                  daysOver > 90
                                    ? "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                                    : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                                }`}
                              >
                                {daysOver}d over
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {e.currency_code}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(e.outstanding_fcy)}</td>
                          <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                            {fmtMoney(e.outstanding_lcy)}
                          </td>
                          <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{fmtMoney(e.running_balance_fcy)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className={rkFootRow}>
                      <td colSpan={5} className="px-3 py-2.5 pl-5 text-right">
                        Supplier Total
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(group.total_fcy)}</td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(group.total_lcy)}</td>
                      <td className="px-3 py-2.5 pr-5" />
                    </tr>
                  </tfoot>
                </table>
              </GroupCard>
            );
          })}

          <GrandTotalPanel
            title={`Total outstanding as at ${asOfText}`}
            items={[
              { label: "All suppliers (LCY)", value: fmtMoney(totalLcy) },
              { label: "Overdue (LCY)", value: fmtMoney(detailStats.overdue), tone: "text-amber-200" },
              ...(summaryTotals?.currencies ?? []).map((c) => ({
                label: `In ${c.currency_code}`,
                value: fmtMoney(c.total),
                tone: "text-emerald-100",
              })),
            ]}
          />
        </div>
      )}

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
