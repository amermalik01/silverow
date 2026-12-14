// app/[slug]/reports/sales_fig_cust/page.tsx
// Sales Figures By Customer(s): posted invoices less credit notes per customer.

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import CustomerLookupModal, { CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import SalespersonLookupModal, { Employee } from "@/app/components/shared/modals/SalespersonLookupModal";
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
/* Types                                                               */
/* ------------------------------------------------------------------ */

type SalesDoc = {
  id: string;
  doc_type: "Invoice" | "Credit Note";
  doc_no: string;
  posting_date: string;
  order_date: string | null;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  salesperson_id: string | null;
  salesperson: string;
  amount_excl: number;
  vat_amount: number;
  amount_incl: number;
};

type SalesGroup = {
  key: string;
  /** Customer no. (Results By Customers); empty for salespersons */
  code: string;
  name: string;
  docs: SalesDoc[];
  invoices: number;
  creditNotes: number;
  sales: number;
  credits: number;
  net: number;
  vat: number;
  incl: number;
};

type ReportType = "summary" | "detailed";
type DateBy = "posting" | "order";
type ResultsBy = "customer" | "salesperson";
type Generated = { from: Date; to: Date; reportType: ReportType; dateBy: DateBy; resultsBy: ResultsBy };

const NO_SALESPERSON = "No salesperson";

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

export default function SalesFiguresByCustomerReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [customers, setCustomers] = useState<CustomerLookupItem[]>([]);
  const [customerModal, setCustomerModal] = useState(false);
  const [salespersons, setSalespersons] = useState<Employee[]>([]);
  const [salespersonModal, setSalespersonModal] = useState(false);
  const [reportType, setReportType] = useState<ReportType>("summary");
  const [dateBy, setDateBy] = useState<DateBy>("posting");
  const [resultsBy, setResultsBy] = useState<ResultsBy>("customer");
  const [showMore, setShowMore] = useState(true);

  // Results
  const [docs, setDocs] = useState<SalesDoc[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleGenerateReport = async () => {
    if (!fromDate || !toDate) {
      setValidationError("Please choose both the From and To dates.");
      return;
    }
    if (fromDate > toDate) {
      setValidationError("The From date must be on or before the To date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("fromDate", format(fromDate, "yyyy-MM-dd"));
      query.append("toDate", format(toDate, "yyyy-MM-dd"));
      if (customers.length) query.append("customerIds", customers.map((c) => c.id).join(","));
      if (salespersons.length) query.append("salespersonIds", salespersons.map((x) => x.id).join(","));
      query.append("dateBy", dateBy);

      const res = await fetch(`/api/reports/sales-fig-cust?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the sales figures.");

      setDocs(Array.isArray(json.data) ? json.data : []);
      setGenerated({ from: fromDate, to: toDate, reportType, dateBy, resultsBy });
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
    setSalespersons([]);
    setReportType("summary");
    setDateBy("posting");
    setResultsBy("customer");
    setDocs([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  // Results follow the settings they were generated with.
  const byPerson = (generated?.resultsBy ?? resultsBy) === "salesperson";
  const detailed = (generated?.reportType ?? reportType) === "detailed";
  const byOrderDate = (generated?.dateBy ?? dateBy) === "order";

  /* One group per customer or salesperson, biggest net sales first */
  const groups = useMemo(() => {
    const map = new Map<string, SalesGroup>();
    docs.forEach((d) => {
      const key = byPerson ? d.salesperson_id || d.salesperson || NO_SALESPERSON : d.customer_id || d.customer_name;
      const g =
        map.get(key) ??
        ({
          key,
          code: byPerson ? "" : d.customer_no,
          name: byPerson ? d.salesperson || NO_SALESPERSON : d.customer_name,
          docs: [],
          invoices: 0,
          creditNotes: 0,
          sales: 0,
          credits: 0,
          net: 0,
          vat: 0,
          incl: 0,
        } as SalesGroup);
      g.docs.push(d);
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
    return [...map.values()].sort((a, b) => b.net - a.net);
  }, [docs, byPerson]);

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

  const hasData = docs.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const share = (v: number) => (totals.net > 0 ? (v / totals.net) * 100 : 0);

  const groupLabel = byPerson ? "salesperson" : "customer";
  const groupLabels = byPerson ? "salespersons" : "customers";
  const dateLabel = byOrderDate ? "order date" : "posting date";

  const exportTo = (bookType: "xlsx" | "csv") => {
    const wb = XLSX.utils.book_new();
    const summary = groups.map((g) => ({
      ...(byPerson ? { Salesperson: g.name } : { "Customer No.": g.code, "Customer Name": g.name }),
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
        ...(byPerson ? { Salesperson: g.name } : { "Customer No.": g.code, "Customer Name": g.name }),
        "Posting Date": fmtDate(d.posting_date),
        "Order Date": fmtDate(d.order_date),
        "Doc. Type": d.doc_type,
        "Doc. No.": d.doc_no,
        ...(byPerson ? { Customer: d.customer_name } : { Salesperson: d.salesperson || "" }),
        "Amount Excl. VAT (LCY)": d.amount_excl,
        "VAT (LCY)": d.vat_amount,
        "Amount Incl. VAT (LCY)": d.amount_incl,
      })),
    );
    if (bookType === "csv") {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailed ? lines : summary), "Sales");
    } else {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), byPerson ? "By Salesperson" : "By Customer");
      if (detailed) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lines), "Documents");
    }
    XLSX.writeFile(wb, `Sales_Figures_By_${byPerson ? "Salesperson" : "Customer"}_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Sales Figures By Customer(s)" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:users-group"
        title="Sales Figures By Customer(s)"
        subtitle="Posted sales invoices less credit notes, by customer or by salesperson."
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
          <>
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
            <Field label="Dates By">
              <Segmented
                value={dateBy}
                onChange={setDateBy}
                options={[
                  { value: "posting", label: "Posting Date" },
                  { value: "order", label: "Order Date" },
                ]}
              />
            </Field>
            <Field label="Results By">
              <Segmented
                value={resultsBy}
                onChange={setResultsBy}
                options={[
                  { value: "customer", label: "Customers" },
                  { value: "salesperson", label: "Salesperson" },
                ]}
              />
            </Field>
          </>
        }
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
        <Field label="Salesperson(s)">
          <LookupField
            value={salespersons.map((x) => [x.employee_code, x.display_name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All salespersons"
            count={salespersons.length}
            onOpen={() => setSalespersonModal(true)}
            onClear={() => setSalespersons([])}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">
            Sales Figures By {byPerson ? "Salesperson" : "Customer"} – {detailed ? "Detailed" : "Summary"}
          </h1>
          <p className="text-sm">
            {companyName} · {periodText} by {dateLabel}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            {
              label: byPerson ? "Salespersons" : "Customers",
              value: groups.length.toLocaleString("en-GB"),
              icon: byPerson ? "tabler:user-star" : "tabler:users",
              tone: "emerald",
            },
            { label: `Invoices · ${totals.invoices}`, value: fmtMoney(totals.sales), icon: "tabler:file-invoice", tone: "teal" },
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
              ? `No posted invoices or credit notes between ${periodText} by ${dateLabel}. Try another period or fewer filters.`
              : "Summary gives one line per customer or salesperson. Detailed lists every invoice and credit note."
          }
        />
      ) : (
        <div className="space-y-4">
          {!detailed ? (
            <GroupCard
              icon="tabler:list-numbers"
              title={byPerson ? "Sales by salesperson" : "Sales by customer"}
              subtitle={`${periodText} by ${dateLabel} · ${groups.length} ${groups.length === 1 ? groupLabel : groupLabels} · highest net sales first${
                companyName ? ` · ${companyName}` : ""
              }`}
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      {byPerson ? (
                        <th className={`${rkTh} pl-5`}>Salesperson</th>
                      ) : (
                        <>
                          <th className={`${rkTh} pl-5`}>Customer No.</th>
                          <th className={rkTh}>Customer Name</th>
                        </>
                      )}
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
                          {byPerson ? (
                            <td className="min-w-[200px] px-3 py-2 pl-5 font-semibold text-slate-900 dark:text-slate-100">{g.name}</td>
                          ) : (
                            <>
                              <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                                {g.code || "—"}
                              </td>
                              <td className="min-w-[200px] px-3 py-2 text-slate-900 dark:text-slate-100">{g.name}</td>
                            </>
                          )}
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
                      <td colSpan={byPerson ? 1 : 2} className="px-3 py-2.5 pl-5 text-right">
                        Total
                      </td>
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
                icon={byPerson ? "tabler:user-star" : "tabler:user"}
                title={
                  byPerson ? (
                    g.name
                  ) : (
                    <>
                      <span className="font-mono text-emerald-800 dark:text-emerald-400">{g.code || "—"}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {g.name}
                    </>
                  )
                }
                subtitle={`${periodText} · ${g.invoices} ${g.invoices === 1 ? "invoice" : "invoices"}${
                  g.creditNotes ? ` · ${g.creditNotes} ${g.creditNotes === 1 ? "credit note" : "credit notes"}` : ""
                }`}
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
                        <th className={rkTh}>Order Date</th>
                        <th className={rkTh}>Doc. Type</th>
                        <th className={rkTh}>Doc. No.</th>
                        <th className={rkTh}>{byPerson ? "Customer" : "Salesperson"}</th>
                        <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount Excl. VAT (LCY)</th>
                        <th className={`${rkTh} text-right`}>VAT (LCY)</th>
                        <th className={`${rkTh} pr-5 text-right`}>Amount Incl. VAT (LCY)</th>
                      </tr>
                    </thead>
                    <tbody className={rkBody}>
                      {g.docs.map((d) => (
                        <tr key={`${d.doc_type}-${d.id}`} className={rkRow}>
                          <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(d.posting_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{fmtDate(d.order_date)}</td>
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
                          <td className="min-w-[160px] px-3 py-2">
                            {byPerson ? (
                              <>
                                <span className="block text-slate-900 dark:text-slate-100">{d.customer_name}</span>
                                {d.customer_no && <span className="block font-mono text-[10px] text-slate-400">{d.customer_no}</span>}
                              </>
                            ) : (
                              d.salesperson || "—"
                            )}
                          </td>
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
                          {byPerson ? "Salesperson Total" : "Customer Total"}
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
            note={`Posted sales invoices and posted credit notes, in local currency, dated by ${dateLabel}. Credit notes are shown in brackets and deducted.`}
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
      {salespersonModal && (
        <SalespersonLookupModal
          open={salespersonModal}
          multiple={true}
          onClose={() => setSalespersonModal(false)}
          onSelectMultiple={(list: Employee[]) => setSalespersons(list)}
        />
      )}
    </div>
  );
}
