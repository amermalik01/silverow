// app/[slug]/reports/sales_fig_seg/page.tsx
// Sales Figures By Buying Group, Segment & Territory: posted invoices less credit
// notes, grouped by the customer's buying group, segment or territory.

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import SetupListLookupModal, { SetupListItem } from "@/app/components/reports/SetupListLookupModal";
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
/* Types & dimension settings                                          */
/* ------------------------------------------------------------------ */

type SalesDoc = {
  id: string;
  doc_type: "Invoice" | "Credit Note";
  doc_no: string;
  posting_date: string;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  salesperson: string;
  segment_id: string | null;
  segment: string;
  territory_id: string | null;
  territory: string;
  buying_group_id: string | null;
  buying_group: string;
  amount_excl: number;
  vat_amount: number;
  amount_incl: number;
};

type Dimension = "buying_group" | "segment" | "territory";
type ReportType = "summary" | "detailed";
type Generated = { from: Date; to: Date; reportType: ReportType; dimension: Dimension };

const DIMENSIONS: Record<
  Dimension,
  { label: string; plural: string; heading: string; icon: string; endpoint: string; param: string; idKey: keyof SalesDoc; nameKey: keyof SalesDoc }
> = {
  buying_group: {
    label: "Buying Group",
    plural: "Buying Groups",
    heading: "Buying Group",
    icon: "tabler:building-community",
    endpoint: "/api/setup/sales/buying_groups",
    param: "buyingGroupIds",
    idKey: "buying_group_id",
    nameKey: "buying_group",
  },
  segment: {
    label: "Segment",
    plural: "Segments",
    heading: "Segment",
    icon: "tabler:chart-donut",
    endpoint: "/api/setup/sales/segments?module=sales",
    param: "segmentIds",
    idKey: "segment_id",
    nameKey: "segment",
  },
  territory: {
    label: "Territory",
    plural: "Territories",
    heading: "Territory",
    icon: "tabler:map-pin",
    endpoint: "/api/setup/sales/territories?module=sales",
    param: "territoryIds",
    idKey: "territory_id",
    nameKey: "territory",
  },
};

type Group = {
  key: string;
  name: string;
  docs: SalesDoc[];
  customers: Set<string>;
  invoices: number;
  creditNotes: number;
  sales: number;
  credits: number;
  net: number;
  vat: number;
  incl: number;
};

const NOT_ASSIGNED = "Not assigned";
const isCredit = (d: SalesDoc) => d.doc_type === "Credit Note";
const red = (v: number) => (v < -0.004 ? "text-rose-600 dark:text-rose-400" : "");

function DocTypeChip({ d }: { d: SalesDoc }) {
  return isCredit(d) ? (
    <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">Credit Note</span>
  ) : (
    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">Invoice</span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function SalesFiguresBySegmentReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [reportType, setReportType] = useState<ReportType>("summary");
  const [dimension, setDimension] = useState<Dimension>("buying_group");
  const [selection, setSelection] = useState<Record<Dimension, SetupListItem[]>>({ buying_group: [], segment: [], territory: [] });
  const [lookupOpen, setLookupOpen] = useState(false);

  // Results
  const [docs, setDocs] = useState<SalesDoc[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const dim = DIMENSIONS[dimension];
  const picked = selection[dimension];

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
      const query = new URLSearchParams();
      query.append("fromDate", format(fromDate, "yyyy-MM-dd"));
      query.append("toDate", format(toDate, "yyyy-MM-dd"));
      if (picked.length) query.append(dim.param, picked.map((p) => p.id).join(","));

      const res = await fetch(`/api/reports/sales-fig-cust?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the sales figures.");

      setDocs(Array.isArray(json.data) ? json.data : []);
      setGenerated({ from: fromDate, to: toDate, reportType, dimension });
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
    setReportType("summary");
    setDimension("buying_group");
    setSelection({ buying_group: [], segment: [], territory: [] });
    setDocs([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  // Results follow the settings they were generated with.
  const shownDim = DIMENSIONS[generated?.dimension ?? dimension];
  const detailed = (generated?.reportType ?? reportType) === "detailed";

  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    docs.forEach((d) => {
      const id = (d[shownDim.idKey] as string | null) || "";
      const name = (d[shownDim.nameKey] as string) || NOT_ASSIGNED;
      const key = id || NOT_ASSIGNED;
      const g =
        map.get(key) ??
        ({ key, name, docs: [], customers: new Set<string>(), invoices: 0, creditNotes: 0, sales: 0, credits: 0, net: 0, vat: 0, incl: 0 } as Group);
      g.docs.push(d);
      g.customers.add(d.customer_id || d.customer_name);
      if (isCredit(d)) {
        g.creditNotes += 1;
        g.credits += d.amount_excl;
      } else {
        g.invoices += 1;
        g.sales += d.amount_excl;
      }
      g.net += d.amount_excl;
      g.vat += d.vat_amount;
      g.incl += d.amount_incl;
      map.set(key, g);
    });
    // Biggest net sales first, "Not assigned" last
    return [...map.values()].sort((a, b) => (a.key === NOT_ASSIGNED ? 1 : b.key === NOT_ASSIGNED ? -1 : b.net - a.net));
  }, [docs, shownDim]);

  const totals = useMemo(
    () =>
      groups.reduce(
        (acc, g) => ({
          invoices: acc.invoices + g.invoices,
          creditNotes: acc.creditNotes + g.creditNotes,
          sales: acc.sales + g.sales,
          credits: acc.credits + g.credits,
          net: acc.net + g.net,
          vat: acc.vat + g.vat,
          incl: acc.incl + g.incl,
        }),
        { invoices: 0, creditNotes: 0, sales: 0, credits: 0, net: 0, vat: 0, incl: 0 },
      ),
    [groups],
  );

  const customerCount = useMemo(() => new Set(docs.map((d) => d.customer_id || d.customer_name)).size, [docs]);
  const hasData = docs.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const share = (v: number) => (totals.net > 0 ? (v / totals.net) * 100 : 0);

  const exportTo = (bookType: "xlsx" | "csv") => {
    const wb = XLSX.utils.book_new();
    const summary = groups.map((g) => ({
      [shownDim.heading]: g.name,
      Customers: g.customers.size,
      Invoices: g.invoices,
      "Credit Notes": g.creditNotes,
      "Sales Excl. VAT (LCY)": Math.round(g.sales * 100) / 100,
      "Credit Notes Excl. VAT (LCY)": Math.round(g.credits * 100) / 100,
      "Net Sales Excl. VAT (LCY)": Math.round(g.net * 100) / 100,
      "VAT (LCY)": Math.round(g.vat * 100) / 100,
      "Net Sales Incl. VAT (LCY)": Math.round(g.incl * 100) / 100,
    }));
    const lines = groups.flatMap((g) =>
      g.docs.map((d) => ({
        [shownDim.heading]: g.name,
        "Posting Date": fmtDate(d.posting_date),
        "Doc. Type": d.doc_type,
        "Doc. No.": d.doc_no,
        "Customer No.": d.customer_no,
        Customer: d.customer_name,
        Salesperson: d.salesperson,
        "Amount Excl. VAT (LCY)": d.amount_excl,
        "VAT (LCY)": d.vat_amount,
        "Amount Incl. VAT (LCY)": d.amount_incl,
      })),
    );
    if (bookType === "csv") {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailed ? lines : summary), "Sales");
    } else {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), `By ${shownDim.heading}`);
      if (detailed) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lines), "Documents");
    }
    XLSX.writeFile(wb, `Sales_Figures_By_${shownDim.heading.replace(/ /g, "_")}_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Sales Figures By Buying Group, Segment & Territory" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:chart-donut-3"
        title="Sales Figures By Buying Group, Segment & Territory"
        subtitle="Posted sales invoices less credit notes, grouped by the customer's buying group, segment or territory."
        canExport={hasData}
        onExcel={() => exportTo("xlsx")}
        onCsv={() => exportTo("csv")}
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
        <Field label="Report Type">
          <Segmented
            value={reportType}
            onChange={setReportType}
            options={[
              { value: "summary", label: "Summary" },
              { value: "detailed", label: "Detailed" },
            ]}
          />
        </Field>
        <Field label="Results By" wide>
          <Segmented
            value={dimension}
            onChange={setDimension}
            options={[
              { value: "buying_group", label: "Buying Group" },
              { value: "segment", label: "Segments" },
              { value: "territory", label: "Territory" },
            ]}
          />
        </Field>
        <Field label={dim.plural} wide>
          <LookupField
            value={picked.map((p) => p.name).join("; ")}
            placeholder={`All ${dim.plural.toLowerCase()}`}
            count={picked.length}
            onOpen={() => setLookupOpen(true)}
            onClear={() => setSelection((prev) => ({ ...prev, [dimension]: [] }))}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">
            Sales Figures By {shownDim.heading} – {detailed ? "Detailed" : "Summary"}
          </h1>
          <p className="text-sm">
            {companyName} · {periodText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: shownDim.plural, value: groups.length.toLocaleString("en-GB"), icon: shownDim.icon, tone: "emerald" },
            { label: "Customers", value: customerCount.toLocaleString("en-GB"), icon: "tabler:users", tone: "teal" },
            { label: `Credit Notes · ${totals.creditNotes}`, value: fmtMoney(totals.credits), icon: "tabler:receipt-refund", tone: "rose" },
            { label: "Net Sales Excl. VAT", value: fmtMoney(totals.net), icon: "tabler:coins", tone: "lime" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Adding up sales..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No posted sales for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `No posted invoices or credit notes between ${periodText}. Try another period or fewer ${shownDim.plural.toLowerCase()}.`
              : "Summary gives one line per buying group, segment or territory. Detailed lists every invoice and credit note."
          }
        />
      ) : (
        <div className="space-y-4">
          {!detailed ? (
            <GroupCard
              icon={shownDim.icon}
              title={`Sales by ${shownDim.heading.toLowerCase()}`}
              subtitle={`${periodText} · ${groups.length} ${groups.length === 1 ? shownDim.label.toLowerCase() : shownDim.plural.toLowerCase()} · highest net sales first${
                companyName ? ` · ${companyName}` : ""
              }`}
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>{shownDim.heading}</th>
                      <th className={`${rkTh} text-right`}>Customers</th>
                      <th className={`${rkTh} text-right`}>Invoices</th>
                      <th className={`${rkTh} text-right`}>Credit Notes</th>
                      <th className={`${rkTh} text-right`}>Sales (LCY)</th>
                      <th className={`${rkTh} text-right`}>Credits (LCY)</th>
                      <th className={`${rkTh} ${rkHeadStrong} text-right`}>Net Sales (LCY)</th>
                      <th className={`${rkTh} text-right`}>VAT (LCY)</th>
                      <th className={`${rkTh} text-right`}>Incl. VAT (LCY)</th>
                      <th className={`${rkTh} w-[150px] pr-5`}>Share</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {groups.map((g) => {
                      const s = share(g.net);
                      return (
                        <tr key={g.key} className={rkRow}>
                          <td
                            className={`min-w-[200px] px-3 py-2 pl-5 font-semibold ${
                              g.key === NOT_ASSIGNED ? "italic text-slate-500" : "text-slate-900 dark:text-slate-100"
                            }`}
                          >
                            {g.name}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{g.customers.size}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{g.invoices}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{g.creditNotes || "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(g.sales)}</td>
                          <td className={`px-3 py-2 text-right tabular-nums ${red(g.credits)}`}>{fmtMoney(g.credits, { dash: true })}</td>
                          <td className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400 ${red(g.net)}`}>
                            {fmtMoney(g.net)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(g.vat)}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmtMoney(g.incl)}</td>
                          <td className="px-3 py-2 pr-5">
                            <div className="flex items-center gap-2">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950/50">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-500"
                                  style={{ width: `${Math.min(100, Math.max(0, s))}%` }}
                                />
                              </div>
                              <span className="w-11 text-right text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">{s.toFixed(1)}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className={rkFootRow}>
                      <td className="px-3 py-2.5 pl-5 text-right">Total</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{customerCount}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{totals.invoices}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{totals.creditNotes}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.sales)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.credits, { dash: true })}</td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(totals.net)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.vat)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.incl)}</td>
                      <td className="px-3 py-2.5 pr-5" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </GroupCard>
          ) : (
            groups.map((g) => (
              <GroupCard
                key={g.key}
                icon={shownDim.icon}
                title={g.name}
                subtitle={`${shownDim.heading} · ${periodText} · ${g.customers.size} ${g.customers.size === 1 ? "customer" : "customers"} · ${g.invoices} ${
                  g.invoices === 1 ? "invoice" : "invoices"
                }${g.creditNotes ? ` · ${g.creditNotes} ${g.creditNotes === 1 ? "credit note" : "credit notes"}` : ""}`}
                chips={[
                  ...(g.creditNotes ? [{ text: `Credits ${fmtMoney(g.credits)}`, tone: "rose" as const }] : []),
                  { text: `Incl. VAT ${fmtMoney(g.incl)}`, tone: "amber" as const },
                  { text: `Net ${fmtMoney(g.net)}`, tone: "solid" as const },
                ]}
                collapsed={Boolean(collapsed[g.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className={rkHeadRow}>
                        <th className={`${rkTh} pl-5`}>Posting Date</th>
                        <th className={rkTh}>Doc. Type</th>
                        <th className={rkTh}>Doc. No.</th>
                        <th className={rkTh}>Customer</th>
                        <th className={rkTh}>Salesperson</th>
                        <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount Excl. VAT (LCY)</th>
                        <th className={`${rkTh} text-right`}>VAT (LCY)</th>
                        <th className={`${rkTh} pr-5 text-right`}>Amount Incl. VAT (LCY)</th>
                      </tr>
                    </thead>
                    <tbody className={rkBody}>
                      {g.docs.map((d) => (
                        <tr key={`${d.doc_type}-${d.id}`} className={rkRow}>
                          <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(d.posting_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <DocTypeChip d={d} />
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-2 font-mono font-semibold ${
                              isCredit(d) ? "text-rose-700 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"
                            }`}
                          >
                            {d.doc_no}
                          </td>
                          <td className="min-w-[170px] px-3 py-2">
                            <span className="block text-slate-900 dark:text-slate-100">{d.customer_name}</span>
                            {d.customer_no && <span className="block font-mono text-[10px] text-slate-400">{d.customer_no}</span>}
                          </td>
                          <td className="px-3 py-2">{d.salesperson || "—"}</td>
                          <td className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${red(d.amount_excl) || "text-emerald-800 dark:text-emerald-400"}`}>
                            {fmtMoney(d.amount_excl)}
                          </td>
                          <td className={`px-3 py-2 text-right tabular-nums ${red(d.vat_amount)}`}>{fmtMoney(d.vat_amount)}</td>
                          <td className={`px-3 py-2 pr-5 text-right font-semibold tabular-nums ${red(d.amount_incl)}`}>{fmtMoney(d.amount_incl)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className={rkFootRow}>
                        <td colSpan={5} className="px-3 py-2.5 pl-5 text-right">
                          {shownDim.heading} Total
                        </td>
                        <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(g.net)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(g.vat)}</td>
                        <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(g.incl)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </GroupCard>
            ))
          )}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Sales Excl. VAT", value: fmtMoney(totals.sales) },
              { label: "Credit Notes Excl. VAT", value: fmtMoney(totals.credits), tone: "text-rose-200" },
              { label: "Net Sales Excl. VAT", value: fmtMoney(totals.net), tone: "text-emerald-100" },
              { label: "Invoices", value: totals.invoices.toLocaleString("en-GB") },
              { label: "Net VAT", value: fmtMoney(totals.vat), tone: "text-amber-200" },
              { label: "Net Sales Incl. VAT", value: fmtMoney(totals.incl), tone: "text-emerald-100" },
            ]}
            note={`Posted sales invoices and posted credit notes, in local currency, grouped by each customer's ${shownDim.heading.toLowerCase()} as set on the customer card. Credit notes are shown in brackets and deducted.`}
          />
        </div>
      )}

      <SetupListLookupModal
        open={lookupOpen}
        title={`Select ${dim.plural}`}
        icon={dim.icon}
        endpoint={dim.endpoint}
        selected={picked}
        onClose={() => setLookupOpen(false)}
        onApply={(items) => setSelection((prev) => ({ ...prev, [dimension]: items }))}
      />
    </div>
  );
}
