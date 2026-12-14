// app/[slug]/reports/sales_depot_anlys/page.tsx
// Customer Depot Sales Analysis: each customer's net sales split by the shipping
// location (depot) the orders went to, with each customer's share of company sales.

"use client";

import { Fragment, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import CustomerLookupModal, { CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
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

type SalesDoc = {
  id: string;
  doc_type: "Invoice" | "Credit Note";
  doc_no: string;
  posting_date: string;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  ship_to_name: string;
  ship_to_city: string;
  amount_excl: number;
  vat_amount: number;
  amount_incl: number;
};

type Location = { key: string; name: string; city: string; docs: SalesDoc[]; net: number; vat: number; incl: number };
type CustomerBlock = { key: string; no: string; name: string; locations: Location[]; net: number; vat: number; incl: number };

type ReportType = "summary" | "detailed";
type Generated = { from: Date; to: Date; reportType: ReportType };

const isCredit = (d: SalesDoc) => d.doc_type === "Credit Note";
const red = (v: number) => (v < -0.004 ? "text-rose-600 dark:text-rose-400" : "");
const pct = (v: number, of: number) => (of ? (v / of) * 100 : 0);
/** Percentage with negatives in brackets, as the amounts. */
const fmtPct = (v: number) => (v < -0.004 ? `(${Math.abs(v).toFixed(2)})%` : `${v.toFixed(2)}%`);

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

export default function CustomerDepotSalesAnalysisReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();
  const company = companyName || "Company";

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [customers, setCustomers] = useState<CustomerLookupItem[]>([]);
  const [customerModal, setCustomerModal] = useState(false);
  const [reportType, setReportType] = useState<ReportType>("summary");

  // Results
  const [docs, setDocs] = useState<SalesDoc[]>([]);
  const [companyTotal, setCompanyTotal] = useState(0);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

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
      query.append("withCompanyTotal", "1");
      if (customers.length) query.append("customerIds", customers.map((c) => c.id).join(","));

      const res = await fetch(`/api/reports/sales-fig-cust?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the depot sales analysis.");

      setDocs(Array.isArray(json.data) ? json.data : []);
      setCompanyTotal(Number(json.companyTotal) || 0);
      setGenerated({ from: fromDate, to: toDate, reportType });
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
    setCustomers([]);
    setReportType("summary");
    setDocs([]);
    setCompanyTotal(0);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const detailed = (generated?.reportType ?? reportType) === "detailed";

  /* Customers (by number), each split by shipping location */
  const blocks = useMemo(() => {
    const map = new Map<string, CustomerBlock & { locMap: Map<string, Location> }>();
    docs.forEach((d) => {
      const cKey = d.customer_id || d.customer_name;
      const c =
        map.get(cKey) ??
        { key: cKey, no: d.customer_no, name: d.customer_name, locations: [], net: 0, vat: 0, incl: 0, locMap: new Map<string, Location>() };
      // No shipping address on the order: the customer's own address
      const locName = d.ship_to_name || d.customer_name;
      const lKey = locName.trim().toLowerCase();
      const l = c.locMap.get(lKey) ?? { key: lKey, name: locName, city: d.ship_to_city, docs: [], net: 0, vat: 0, incl: 0 };
      l.docs.push(d);
      l.net += d.amount_excl;
      l.vat += d.vat_amount;
      l.incl += d.amount_incl;
      if (!l.city && d.ship_to_city) l.city = d.ship_to_city;
      c.locMap.set(lKey, l);
      c.net += d.amount_excl;
      c.vat += d.vat_amount;
      c.incl += d.amount_incl;
      map.set(cKey, c);
    });
    return [...map.values()]
      .map(({ locMap, ...c }) => ({ ...c, locations: [...locMap.values()].sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => (a.no || a.name).localeCompare(b.no || b.name, undefined, { numeric: true }));
  }, [docs]);

  const totals = useMemo(
    () => ({
      net: blocks.reduce((s, b) => s + b.net, 0),
      incl: blocks.reduce((s, b) => s + b.incl, 0),
      locations: blocks.reduce((s, b) => s + b.locations.length, 0),
    }),
    [blocks],
  );

  const hasData = docs.length > 0;
  const periodText = generated ? `From ${fmtDate(generated.from)} to ${fmtDate(generated.to)}` : "";

  const exportTo = (bookType: "xlsx" | "csv") => {
    const rows: Record<string, string | number>[] = blocks.flatMap((b): Record<string, string | number>[] =>
      detailed
        ? b.locations.flatMap((l) =>
            l.docs.map((d) => ({
              "Customer No.": b.no,
              "Customer Name": b.name,
              "Shipping Location": l.name,
              "Posting Date": fmtDate(d.posting_date),
              "Doc. Type": d.doc_type,
              "Doc. No.": d.doc_no,
              "Amount Excl. VAT (LCY)": d.amount_excl,
              "VAT (LCY)": d.vat_amount,
              "Amount Incl. VAT (LCY)": d.amount_incl,
            })),
          )
        : b.locations.map((l) => ({
            "Customer No.": b.no,
            "Customer Name": b.name,
            "Shipping Location": l.name,
            "Total Amount Excl. VAT (LCY)": Math.round(l.net * 100) / 100,
            "% of Customer Sales": Math.round(pct(l.net, b.net) * 100) / 100,
            "Customer % of Company Sales": Math.round(pct(b.net, companyTotal) * 100) / 100,
          })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Depot Sales");
    XLSX.writeFile(wb, `Customer_Depot_Sales_${detailed ? "Detailed" : "Summary"}_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer Depot Sales Analysis" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:building-warehouse"
        title="Customer Depot Sales Analysis"
        subtitle="Each customer's net sales by shipping location, and their share of total company sales."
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
        <Field label="Customer(s)">
          <LookupField
            value={customers.map((c) => [c.customer_code, c.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All customers"
            count={customers.length}
            onOpen={() => setCustomerModal(true)}
            onClear={() => setCustomers([])}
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
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Customer Depot Sales Analysis – {detailed ? "Detailed" : "Summary"}</h1>
          <p className="text-sm">
            {companyName} · {periodText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Customers", value: blocks.length.toLocaleString("en-GB"), icon: "tabler:users", tone: "emerald" },
            { label: "Shipping Locations", value: totals.locations.toLocaleString("en-GB"), icon: "tabler:map-pin", tone: "teal" },
            { label: "Net Sales Excl. VAT", value: fmtMoney(totals.net), icon: "tabler:coins", tone: "lime" },
            { label: `Share of ${company} Sales`, value: fmtPct(pct(totals.net, companyTotal)), icon: "tabler:chart-pie", tone: "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Splitting sales by depot..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No posted sales for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `No posted invoices or credit notes ${periodText.toLowerCase()}. Try another period or fewer customers.`
              : "Summary shows each customer's sales per shipping location. Detailed lists the invoices and credit notes under each location."
          }
        />
      ) : (
        <div className="space-y-4">
          {blocks.map((b) => {
            const companyShare = pct(b.net, companyTotal);
            return (
              <GroupCard
                key={b.key}
                icon="tabler:user"
                title={
                  <>
                    <span className="font-mono text-emerald-800 dark:text-emerald-400">{b.no || "—"}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    {b.name}
                  </>
                }
                subtitle={`${periodText} · ${b.locations.length} shipping ${b.locations.length === 1 ? "location" : "locations"}`}
                chips={[
                  { text: `${fmtPct(companyShare)} of company sales`, tone: companyShare < 0 ? "rose" : "teal" },
                  { text: `Total ${fmtMoney(b.net)}`, tone: b.net < 0 ? "rose" : "solid" },
                ]}
                collapsed={Boolean(collapsed[b.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [b.key]: !prev[b.key] }))}
              >
                <div className="overflow-x-auto">
                  {!detailed ? (
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className={rkHeadRow}>
                          <th className={`${rkTh} pl-5`}>Shipping Location</th>
                          <th className={`${rkTh} ${rkHeadStrong} text-right`}>Total Amount (Excl. VAT)</th>
                          <th className={`${rkTh} w-[220px] pr-5 text-right`}>Percentage of Total Sales</th>
                        </tr>
                      </thead>
                      <tbody className={rkBody}>
                        {b.locations.map((l) => {
                          const s = pct(l.net, b.net);
                          return (
                            <tr key={l.key} className={rkRow}>
                              <td className="min-w-[220px] px-3 py-2 pl-5 text-slate-900 dark:text-slate-100">
                                {l.name}
                                {l.city && <span className="ml-1.5 text-[11px] text-slate-400">· {l.city}</span>}
                              </td>
                              <td className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${red(l.net) || "text-emerald-800 dark:text-emerald-400"}`}>
                                {fmtMoney(l.net)}
                              </td>
                              <td className="px-3 py-2 pr-5">
                                <div className="flex items-center justify-end gap-2">
                                  <div className="h-2 w-24 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950/50">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-500"
                                      style={{ width: `${Math.min(100, Math.max(0, s))}%` }}
                                    />
                                  </div>
                                  <span className={`w-16 text-right font-semibold tabular-nums ${red(s)}`}>{fmtPct(s)}</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className={rkHeadRow}>
                          <th className={`${rkTh} pl-5`}>Posting Date</th>
                          <th className={rkTh}>Doc. Type</th>
                          <th className={rkTh}>Doc. No.</th>
                          <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount Excl. VAT (LCY)</th>
                          <th className={`${rkTh} text-right`}>VAT (LCY)</th>
                          <th className={`${rkTh} pr-5 text-right`}>Amount Incl. VAT (LCY)</th>
                        </tr>
                      </thead>
                      <tbody className={rkBody}>
                        {b.locations.map((l) => (
                          <Fragment key={l.key}>
                            <tr className="bg-slate-50 dark:bg-slate-900/60">
                              <td colSpan={6} className="px-3 py-2 pl-5 text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                                {l.name}
                                {l.city && <span className="ml-1.5 font-normal normal-case text-slate-400">· {l.city}</span>}
                                <span className="ml-2 font-semibold normal-case text-emerald-700 dark:text-emerald-400">{fmtPct(pct(l.net, b.net))} of customer sales</span>
                              </td>
                            </tr>
                            {l.docs.map((d) => (
                              <tr key={`${d.doc_type}-${d.id}`} className={rkRow}>
                                <td className="whitespace-nowrap px-3 py-2 pl-7">{fmtDate(d.posting_date)}</td>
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
                                <td className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${red(d.amount_excl) || "text-emerald-800 dark:text-emerald-400"}`}>
                                  {fmtMoney(d.amount_excl)}
                                </td>
                                <td className={`px-3 py-2 text-right tabular-nums ${red(d.vat_amount)}`}>{fmtMoney(d.vat_amount)}</td>
                                <td className={`px-3 py-2 pr-5 text-right font-semibold tabular-nums ${red(d.amount_incl)}`}>{fmtMoney(d.amount_incl)}</td>
                              </tr>
                            ))}
                            <tr className="border-t border-slate-200 bg-emerald-50/50 font-semibold dark:border-slate-700 dark:bg-emerald-950/20">
                              <td colSpan={3} className="px-3 py-2 pl-5 text-right text-slate-700 dark:text-slate-200">
                                {l.name} – Total
                              </td>
                              <td className={`px-3 py-2 text-right font-bold tabular-nums ${red(l.net)}`}>{fmtMoney(l.net)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(l.vat)}</td>
                              <td className="px-3 py-2 pr-5 text-right tabular-nums">{fmtMoney(l.incl)}</td>
                            </tr>
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Customer totals, as the legacy report */}
                <div className="space-y-1 border-t-2 border-emerald-200 bg-emerald-50 px-5 py-3 text-right text-xs text-slate-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-slate-100">
                  <p>
                    <span className="font-semibold">Total Amount (Excl. VAT) For {b.name}:</span>{" "}
                    <span className={`font-bold tabular-nums ${red(b.net)}`}>{fmtMoney(b.net)}</span>
                  </p>
                  <p>
                    <span className="font-semibold">
                      Percentage of {b.name} to Total {company} Sales:
                    </span>{" "}
                    <span className={`font-bold tabular-nums ${red(companyShare)}`}>{fmtPct(companyShare)}</span>
                  </p>
                </div>
              </GroupCard>
            );
          })}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Customers shown (Excl. VAT)", value: fmtMoney(totals.net), tone: "text-emerald-100" },
              { label: `Total ${company} Sales (Excl. VAT)`, value: fmtMoney(companyTotal) },
              { label: "Share of Company Sales", value: fmtPct(pct(totals.net, companyTotal)), tone: "text-amber-200" },
            ]}
            note="Posted sales invoices less posted credit notes, in local currency. The shipping location is the ship-to address of the sales order; without one, the customer's own address is used. Company sales are all customers' net sales for the same period."
          />
        </div>
      )}

      {customerModal && (
        <CustomerLookupModal
          open={customerModal}
          multiple={true}
          onClose={() => setCustomerModal(false)}
          onSelectMultiple={(list: CustomerLookupItem[]) => setCustomers(list)}
        />
      )}
    </div>
  );
}
