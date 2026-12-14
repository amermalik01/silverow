// app/[slug]/reports/sales_unposted_det/page.tsx
// Unposted Customer Orders Detail – Breakdown by Items (G.L): the lines of each
// customer's unposted sales orders, credit notes (and optionally sales quotes).

"use client";

import { Fragment, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfYear } from "date-fns";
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
  rkTh,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Section = "order" | "quote" | "credit";

type Line = {
  section: Section;
  doc_id: string;
  doc_no: string;
  posting_date: string;
  order_date: string | null;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  line_id: string;
  item_no: string;
  description: string;
  uom: string;
  vat_percent: number;
  qty: number;
  unit_price: number;
  discount: number;
  amount: number;
};

type Doc = { id: string; no: string; date: string | null; lines: Line[]; discount: number; amount: number };
type SectionBlock = { section: Section; docs: Doc[]; discount: number; amount: number };
type CustomerBlock = { key: string; no: string; name: string; sections: SectionBlock[]; orders: number; quotes: number; credits: number };

type YesNo = "no" | "yes";
type DateBy = "posting" | "order";
type Generated = { from: Date; to: Date; quotes: boolean; dateBy: DateBy };

const SECTION_ORDER: Section[] = ["order", "quote", "credit"];
const SECTION_INFO: Record<Section, { title: string; docLabel: string; totalLabel: string }> = {
  order: { title: "Sales Orders", docLabel: "Order No.", totalLabel: "Total Sales Order" },
  quote: { title: "Sales Quotes", docLabel: "Quote No.", totalLabel: "Total Sales Quote" },
  credit: { title: "Credit Notes", docLabel: "Credit Note No.", totalLabel: "Total Credit Note" },
};

const vatLabel = (pct: number) => (pct > 0 ? `${Number(pct.toFixed(2))}% VAT` : "Exempt");
const fmtQty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function UnpostedCustomerOrdersDetailReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfYear(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [customers, setCustomers] = useState<CustomerLookupItem[]>([]);
  const [customerModal, setCustomerModal] = useState(false);
  const [includeQuotes, setIncludeQuotes] = useState<YesNo>("no");
  const [dateBy, setDateBy] = useState<DateBy>("posting");

  // Results
  const [lines, setLines] = useState<Line[]>([]);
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
      query.append("includeQuotes", String(includeQuotes === "yes"));
      query.append("dateBy", dateBy);
      if (customers.length) query.append("customerIds", customers.map((c) => c.id).join(","));

      const res = await fetch(`/api/reports/sales-unposted-det?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");

      setLines(Array.isArray(json.data) ? json.data : []);
      setGenerated({ from: fromDate, to: toDate, quotes: includeQuotes === "yes", dateBy });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setFromDate(startOfYear(new Date()));
    setToDate(startOfDay(new Date()));
    setCustomers([]);
    setIncludeQuotes("no");
    setDateBy("posting");
    setLines([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const byOrderDate = (generated?.dateBy ?? dateBy) === "order";

  /* Customer → section → document → lines */
  const blocks = useMemo(() => {
    const custMap = new Map<string, { no: string; name: string; secs: Map<Section, Map<string, Doc>> }>();
    lines.forEach((l) => {
      const cKey = l.customer_id || l.customer_name;
      const c = custMap.get(cKey) ?? { no: l.customer_no, name: l.customer_name, secs: new Map() };
      const sec = c.secs.get(l.section) ?? new Map<string, Doc>();
      const doc = sec.get(l.doc_id) ?? { id: l.doc_id, no: l.doc_no, date: byOrderDate ? l.order_date : l.posting_date, lines: [], discount: 0, amount: 0 };
      doc.lines.push(l);
      doc.discount += l.discount;
      doc.amount += l.amount;
      sec.set(l.doc_id, doc);
      c.secs.set(l.section, sec);
      custMap.set(cKey, c);
    });

    const out: CustomerBlock[] = [...custMap.entries()].map(([key, c]) => {
      const sections: SectionBlock[] = SECTION_ORDER.filter((s) => c.secs.has(s)).map((s) => {
        const docs = [...(c.secs.get(s) as Map<string, Doc>).values()];
        return {
          section: s,
          docs,
          discount: docs.reduce((t, d) => t + d.discount, 0),
          amount: docs.reduce((t, d) => t + d.amount, 0),
        };
      });
      const sum = (s: Section) => sections.find((x) => x.section === s)?.amount ?? 0;
      return { key, no: c.no, name: c.name, sections, orders: sum("order"), quotes: sum("quote"), credits: sum("credit") };
    });
    return out.sort((a, b) => (a.no || a.name).localeCompare(b.no || b.name, undefined, { numeric: true }));
  }, [lines, byOrderDate]);

  const totals = useMemo(() => {
    const orders = blocks.reduce((s, b) => s + b.orders, 0);
    const quotes = blocks.reduce((s, b) => s + b.quotes, 0);
    const credits = blocks.reduce((s, b) => s + b.credits, 0);
    const docCount = (s: Section) => new Set(lines.filter((l) => l.section === s).map((l) => l.doc_id)).size;
    return { orders, quotes, credits, net: orders + quotes - credits, orderDocs: docCount("order"), quoteDocs: docCount("quote"), creditDocs: docCount("credit") };
  }, [blocks, lines]);

  const hasData = lines.length > 0;
  const showQuotes = generated?.quotes ?? includeQuotes === "yes";
  const periodText = generated
    ? `${byOrderDate ? "Order" : "Posting"} Date From ${fmtDate(generated.from)} to ${fmtDate(generated.to)}`
    : "";

  const exportTo = (bookType: "xlsx" | "csv") => {
    const rows = lines.map((l) => ({
      "Customer No.": l.customer_no,
      "Customer Name": l.customer_name,
      Document: SECTION_INFO[l.section].title.replace(/s$/, ""),
      "Doc. No.": l.doc_no,
      Date: fmtDate(byOrderDate ? l.order_date : l.posting_date),
      "Item No.": l.item_no,
      Description: l.description,
      UOM: l.uom,
      "VAT Rate": vatLabel(l.vat_percent),
      "Qty.": l.qty,
      "Unit Price": l.unit_price,
      "Discount (Excl. VAT)": l.discount,
      "Total Amount (Excl. VAT)": l.amount,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Unposted Lines");
    XLSX.writeFile(wb, `Unposted_Customer_Orders_Detail_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  const amountCls = (v: number) => `tabular-nums ${v < -0.004 ? "text-rose-600 dark:text-rose-400" : ""}`;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Unposted Customer Orders Detail" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:clipboard-list"
        title="Unposted Customer Orders Detail - Breakdown by Items (G.L)"
        subtitle="Item and G/L lines of each customer's sales orders and credit notes not yet posted."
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
        <Field label="Include Sales Quote">
          <Segmented
            value={includeQuotes}
            onChange={setIncludeQuotes}
            options={[
              { value: "no", label: "No" },
              { value: "yes", label: "Yes" },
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
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Unposted Customer Orders Detail - Breakdown by Items (G.L)</h1>
          <p className="text-sm">
            {companyName} · {periodText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Customers", value: blocks.length.toLocaleString("en-GB"), icon: "tabler:users", tone: "emerald" },
            { label: `Sales Orders · ${totals.orderDocs}`, value: fmtMoney(totals.orders), icon: "tabler:shopping-cart", tone: "teal" },
            showQuotes
              ? { label: `Sales Quotes · ${totals.quoteDocs}`, value: fmtMoney(totals.quotes), icon: "tabler:file-description", tone: "amber" }
              : { label: `Credit Notes · ${totals.creditDocs}`, value: fmtMoney(totals.credits), icon: "tabler:receipt-refund", tone: "rose" },
            { label: "Total Amount (Excl. VAT)", value: fmtMoney(totals.net), icon: "tabler:coins", tone: "lime" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Collecting unposted lines..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No unposted orders for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing unposted with a ${byOrderDate ? "order" : "posting"} date in this period. Try a wider period or fewer customers.`
              : "Lists every item and G/L line of the sales orders and credit notes still to be posted, customer by customer."
          }
        />
      ) : (
        <div className="space-y-4">
          {blocks.map((b) => {
            const net = b.orders + b.quotes - b.credits;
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
                subtitle={periodText}
                chips={[
                  ...(b.credits ? [{ text: `Credit Notes ${fmtMoney(b.credits)}`, tone: "rose" as const }] : []),
                  { text: `Total ${fmtMoney(net)}`, tone: "solid" as const },
                ]}
                collapsed={Boolean(collapsed[b.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [b.key]: !prev[b.key] }))}
              >
                <div className="space-y-4 py-3">
                  {b.sections.map((sec) => {
                    const info = SECTION_INFO[sec.section];
                    return (
                      <div key={sec.section}>
                        <h4
                          className={`px-5 pb-2 text-sm font-bold ${
                            sec.section === "credit" ? "text-rose-700 dark:text-rose-400" : "text-slate-900 dark:text-white"
                          }`}
                        >
                          {info.title}
                        </h4>
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className={rkHeadRow}>
                                <th className={`${rkTh} pl-5`}>Item No.</th>
                                <th className={rkTh}>Description</th>
                                <th className={rkTh}>UOM</th>
                                <th className={rkTh}>VAT Rate</th>
                                <th className={`${rkTh} text-right`}>Qty.</th>
                                <th className={`${rkTh} text-right`}>Unit Price</th>
                                <th className={`${rkTh} text-right`}>Discount (Excl. VAT)</th>
                                <th className={`${rkTh} ${rkHeadStrong} pr-5 text-right`}>Total Amount (Excl. VAT)</th>
                              </tr>
                            </thead>
                            <tbody className={rkBody}>
                              {sec.docs.map((d) => (
                                <Fragment key={d.id}>
                                  <tr className="bg-slate-100/80 font-semibold text-slate-800 dark:bg-slate-900/70 dark:text-slate-100">
                                    <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(d.date)}</td>
                                    <td colSpan={7} className="px-3 py-2">
                                      {info.docLabel} <span className="font-mono">{d.no}</span>
                                    </td>
                                  </tr>
                                  {d.lines.map((l) => (
                                    <tr key={l.line_id} className="hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20">
                                      <td className="whitespace-nowrap px-3 py-1.5 pl-5 font-mono text-emerald-800 dark:text-emerald-400">{l.item_no || "—"}</td>
                                      <td className="min-w-[220px] px-3 py-1.5 text-slate-900 dark:text-slate-100">{l.description}</td>
                                      <td className="px-3 py-1.5">{l.uom}</td>
                                      <td className="whitespace-nowrap px-3 py-1.5">{vatLabel(l.vat_percent)}</td>
                                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtQty(l.qty)}</td>
                                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtMoney(l.unit_price)}</td>
                                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtMoney(l.discount)}</td>
                                      <td className={`px-3 py-1.5 pr-5 text-right font-semibold ${amountCls(l.amount)}`}>{fmtMoney(l.amount)}</td>
                                    </tr>
                                  ))}
                                  <tr className="bg-slate-50 font-semibold text-slate-700 dark:bg-slate-900/40 dark:text-slate-200">
                                    <td className="px-3 py-1.5 pl-5" />
                                    <td colSpan={5} className="px-3 py-1.5">
                                      Total
                                    </td>
                                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtMoney(d.discount)}</td>
                                    <td className={`px-3 py-1.5 pr-5 text-right ${amountCls(d.amount)}`}>{fmtMoney(d.amount)}</td>
                                  </tr>
                                </Fragment>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="border-t-2 border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                                <td className="px-3 py-2.5 pl-5" />
                                <td colSpan={5} className="px-3 py-2.5">
                                  {info.totalLabel}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(sec.discount)}</td>
                                <td className="bg-emerald-700 px-3 py-2.5 pr-5 text-right tabular-nums text-white">{fmtMoney(sec.amount)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>
                    );
                  })}

                  {/* Customer totals, as the legacy report */}
                  <div className="mx-5 overflow-hidden rounded-xl border border-emerald-200 dark:border-emerald-900">
                    <p className="bg-emerald-50 px-4 py-2 text-sm font-bold text-slate-900 dark:bg-emerald-950/30 dark:text-white">Total For {b.name}</p>
                    <div className={`grid gap-2 px-4 py-2.5 text-xs ${showQuotes ? "grid-cols-4" : "grid-cols-3"}`}>
                      <div>
                        <p className="font-semibold text-slate-500">Sales Orders</p>
                        <p className="font-bold tabular-nums text-slate-900 dark:text-white">{fmtMoney(b.orders)}</p>
                      </div>
                      {showQuotes && (
                        <div>
                          <p className="font-semibold text-slate-500">Sales Quotes</p>
                          <p className="font-bold tabular-nums text-slate-900 dark:text-white">{fmtMoney(b.quotes)}</p>
                        </div>
                      )}
                      <div>
                        <p className="font-semibold text-slate-500">Credit Notes</p>
                        <p className="font-bold tabular-nums text-rose-700 dark:text-rose-400">{fmtMoney(b.credits)}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-slate-500">Total Amount (Excl. VAT)</p>
                        <p className={`font-extrabold ${amountCls(net)} text-emerald-800 dark:text-emerald-300`}>{fmtMoney(net)}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </GroupCard>
            );
          })}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: `Sales Orders (${totals.orderDocs})`, value: fmtMoney(totals.orders) },
              ...(showQuotes ? [{ label: `Sales Quotes (${totals.quoteDocs})`, value: fmtMoney(totals.quotes), tone: "text-amber-200" }] : []),
              { label: `Credit Notes (${totals.creditDocs})`, value: fmtMoney(totals.credits), tone: "text-rose-200" },
              { label: "Total Amount (Excl. VAT)", value: fmtMoney(totals.net), tone: "text-emerald-100" },
            ]}
            note="Documents not posted yet, in local currency. Total Amount is sales orders (and quotes, when included) less credit notes. Item lines show the item no.; G/L lines show the G/L account no."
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
