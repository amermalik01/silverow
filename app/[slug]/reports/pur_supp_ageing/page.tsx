// app/[slug]/reports/pur_supp_ageing/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay } from "date-fns";
import * as XLSX from "xlsx";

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

const BUCKETS: { key: keyof Omit<Buckets, "total">; fcy: keyof SummaryRow; label: string; bar: string; text: string }[] = [
  { key: "b0_30", fcy: "fcy_b0_30", label: "0 – 30 days", bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" },
  { key: "b31_60", fcy: "fcy_b31_60", label: "31 – 60 days", bar: "bg-lime-500", text: "text-lime-700 dark:text-lime-400" },
  { key: "b61_90", fcy: "fcy_b61_90", label: "61 – 90 days", bar: "bg-amber-400", text: "text-amber-700 dark:text-amber-400" },
  { key: "b91_120", fcy: "fcy_b91_120", label: "91 – 120 days", bar: "bg-orange-500", text: "text-orange-700 dark:text-orange-400" },
  { key: "b_over_120", fcy: "fcy_b_over_120", label: "Over 120 days", bar: "bg-rose-500", text: "text-rose-700 dark:text-rose-400" },
];

/* Stacked bar of the ageing buckets */
function AgeBar({ values, className = "h-2" }: { values: number[]; className?: string }) {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  return (
    <div className={`flex w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 ${className}`}>
      {total > 0 &&
        values.map((v, i) =>
          v > 0 ? (
            <div key={BUCKETS[i].key} className={BUCKETS[i].bar} style={{ width: `${(v / total) * 100}%` }} title={BUCKETS[i].label} />
          ) : null,
        )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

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
        setSummaryData(json.data || []);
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
      const rows = summaryData.map((r) => ({
        "Supplier No": r.vendor_no,
        Name: r.vendor_name,
        Currency: r.currency_code,
        Total: r.total_fcy,
        "0 - 30 Days": r.fcy_b0_30,
        "31 - 60 Days": r.fcy_b31_60,
        "61 - 90 Days": r.fcy_b61_90,
        "91 - 120 Days": r.fcy_b91_120,
        "Over 120 Days": r.fcy_b_over_120,
      }));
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

      {hasData && <KpiTiles items={kpis} />}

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
        <div className="space-y-4">
          {/* Ageing profile */}
          {profile && Number(profile.total) !== 0 && (
            <section className={`${rkCard} p-5`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">Ageing profile (LCY)</h3>
                <span className="text-xs text-slate-500">As at {asOfText}</span>
              </div>
              <AgeBar values={BUCKETS.map((b) => Number(profile[b.key] || 0))} className="h-4" />
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {BUCKETS.map((b) => {
                  const v = Number(profile[b.key] || 0);
                  const pct = profile.total ? (v / Number(profile.total)) * 100 : 0;
                  return (
                    <div key={b.key} className="rounded-xl border border-slate-200/80 px-3 py-2 dark:border-slate-800">
                      <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        <span className={`h-2.5 w-2.5 rounded-sm ${b.bar}`} />
                        {b.label}
                      </p>
                      <p className={`text-sm font-bold tabular-nums ${b.text}`}>{fmtMoney(v)}</p>
                      <p className="text-[10px] text-slate-400">{pct.toFixed(1)}%</p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <GroupCard
            icon="tabler:building-store"
            title="Balances by supplier"
            subtitle={`As at ${asOfText} · ${summaryData.length} ${summaryData.length === 1 ? "line" : "lines"}${companyName ? ` · ${companyName}` : ""}`}
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className={rkHeadRow}>
                  <th className={`${rkTh} pl-5`}>Supplier No.</th>
                  <th className={rkTh}>Name</th>
                  <th className={`${rkTh} text-center`}>Cur.</th>
                  <th className={`${rkTh} w-[120px]`}>Profile</th>
                  <th className={`${rkTh} ${rkHeadStrong} text-right`}>Total</th>
                  {BUCKETS.map((b, i) => (
                    <th key={b.key} className={`${rkTh} text-right ${i === BUCKETS.length - 1 ? "pr-5" : ""}`}>
                      {b.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={rkBody}>
                {summaryData.map((row) => (
                  <tr key={`${row.vendor_id}-${row.currency_code}`} className={rkRow}>
                    <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                      {row.vendor_no}
                    </td>
                    <td className="min-w-[170px] px-3 py-2 text-slate-900 dark:text-slate-100">{row.vendor_name}</td>
                    <td className="px-3 py-2 text-center">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {row.currency_code}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <AgeBar values={BUCKETS.map((b) => Number(row[b.fcy] || 0))} />
                    </td>
                    <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                      {fmtMoney(row.total_fcy, { dash: true })}
                    </td>
                    {BUCKETS.map((b, i) => (
                      <td
                        key={b.key}
                        className={`px-3 py-2 text-right tabular-nums ${Number(row[b.fcy]) ? b.text : "text-slate-400"} ${
                          i === BUCKETS.length - 1 ? "pr-5" : ""
                        }`}
                      >
                        {fmtMoney(row[b.fcy] as number, { dash: true })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {summaryTotals && (summaryTotals.lcy || summaryTotals.currencies.length > 0) && (
                <tfoot>
                  {summaryTotals.lcy && (
                    <tr className={rkFootRow}>
                      <td colSpan={4} className="px-3 py-2.5 pl-5 text-right">
                        Total (LCY)
                      </td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">
                        {fmtMoney(summaryTotals.lcy.total)}
                      </td>
                      {BUCKETS.map((b, i) => (
                        <td key={b.key} className={`px-3 py-2.5 text-right tabular-nums ${i === BUCKETS.length - 1 ? "pr-5" : ""}`}>
                          {fmtMoney(summaryTotals.lcy?.[b.key], { dash: true })}
                        </td>
                      ))}
                    </tr>
                  )}
                  {summaryTotals.currencies.map((curr) => (
                    <tr
                      key={curr.currency_code}
                      className="border-t border-emerald-100 bg-emerald-50/50 text-xs font-semibold text-slate-700 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-slate-300"
                    >
                      <td colSpan={4} className="px-3 py-2 pl-5 text-right">
                        Total ({curr.currency_code})
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums">{fmtMoney(curr.total)}</td>
                      {BUCKETS.map((b, i) => (
                        <td key={b.key} className={`px-3 py-2 text-right tabular-nums ${i === BUCKETS.length - 1 ? "pr-5" : ""}`}>
                          {fmtMoney(curr[b.key] ?? 0, { dash: true })}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tfoot>
              )}
            </table>
          </GroupCard>

          <GrandTotalPanel
            title={`Total outstanding as at ${asOfText}`}
            items={[
              ...(summaryTotals?.lcy ? [{ label: "All suppliers (LCY)", value: fmtMoney(summaryTotals.lcy.total) }] : []),
              ...(summaryTotals?.currencies ?? []).map((c) => ({
                label: `In ${c.currency_code}`,
                value: fmtMoney(c.total),
                tone: "text-emerald-100",
              })),
            ]}
          />
        </div>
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
