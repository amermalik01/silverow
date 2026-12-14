// app/[slug]/reports/sales_avg_pay/page.tsx
// Customer Average Payment Days: how long customers take to pay their invoices.

"use client";

import { useMemo, useState } from "react";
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
  rkFootRow,
  rkHeadRow,
  rkHeadStrong,
  rkInput,
  rkRow,
  rkTh,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types & helpers                                                     */
/* ------------------------------------------------------------------ */

type PaidLine = {
  id: string;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  invoice_no: string;
  invoice_date: string;
  due_date: string | null;
  payment_no: string;
  payment_date: string;
  amount_lcy: number;
  days_to_pay: number;
  days_late: number | null;
};

type Stats = {
  amount: number;
  invoices: number;
  avgDays: number;
  avgLate: number | null;
  onTimePct: number | null;
  slowest: number;
};

type CustomerBlock = Stats & { key: string; no: string; name: string; lines: PaidLine[] };
type View = "summary" | "customer";
type Generated = { from: Date; to: Date };

/** Amount-weighted averages, so a big invoice counts more than a small one. */
function statsOf(lines: PaidLine[]): Stats {
  const amount = lines.reduce((s, l) => s + l.amount_lcy, 0);
  const weight = (l: PaidLine) => (amount > 0 ? l.amount_lcy : 1);
  const wSum = lines.reduce((s, l) => s + weight(l), 0) || 1;
  const avgDays = lines.reduce((s, l) => s + l.days_to_pay * weight(l), 0) / wSum;
  const withDue = lines.filter((l) => l.days_late !== null);
  const dueW = withDue.reduce((s, l) => s + weight(l), 0);
  const avgLate = withDue.length ? withDue.reduce((s, l) => s + (l.days_late as number) * weight(l), 0) / (dueW || 1) : null;
  const onTimePct = withDue.length ? (withDue.filter((l) => (l.days_late as number) <= 0).length / withDue.length) * 100 : null;
  return {
    amount,
    invoices: new Set(lines.map((l) => l.invoice_no)).size,
    avgDays,
    avgLate,
    onTimePct,
    slowest: lines.reduce((m, l) => Math.max(m, l.days_to_pay), 0),
  };
}

const days = (n: number) => `${Math.round(n)} ${Math.round(n) === 1 ? "day" : "days"}`;

function LateChip({ value }: { value: number | null }) {
  if (value === null) return <span className="text-slate-400">—</span>;
  const v = Math.round(value);
  if (v <= 0)
    return (
      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
        {v === 0 ? "On due date" : `${-v}d early`}
      </span>
    );
  return (
    <span
      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
        v > 30 ? "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300" : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
      }`}
    >
      {v}d late
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CustomerAveragePaymentDaysReport() {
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

  // Results
  const [lines, setLines] = useState<PaidLine[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [view, setView] = useState<View>("summary");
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
      if (customers.length) query.append("customerIds", customers.map((c) => c.id).join(","));

      const res = await fetch(`/api/reports/sales-avg-pay?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");

      setLines(Array.isArray(json.data) ? json.data : []);
      setGenerated({ from: fromDate, to: toDate });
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
    setLines([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const blocks = useMemo(() => {
    const map = new Map<string, { no: string; name: string; lines: PaidLine[] }>();
    lines.forEach((l) => {
      const key = l.customer_id || l.customer_name;
      const b = map.get(key) ?? { no: l.customer_no, name: l.customer_name, lines: [] };
      b.lines.push(l);
      map.set(key, b);
    });
    const out: CustomerBlock[] = [...map.entries()].map(([key, b]) => ({ key, ...b, ...statsOf(b.lines) }));
    // Slowest payers first
    return out.sort((a, b) => b.avgDays - a.avgDays);
  }, [lines]);

  const overall = useMemo(() => statsOf(lines), [lines]);
  const hasData = lines.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const maxDays = Math.max(1, ...blocks.map((b) => b.avgDays));

  const exportTo = (bookType: "xlsx" | "csv") => {
    const wb = XLSX.utils.book_new();
    const summary = blocks.map((b) => ({
      "Customer No.": b.no,
      "Customer Name": b.name,
      "Invoices Paid": b.invoices,
      "Amount Paid (LCY)": Math.round(b.amount * 100) / 100,
      "Average Payment Days": Math.round(b.avgDays * 10) / 10,
      "Average Days After Due": b.avgLate === null ? "" : Math.round(b.avgLate * 10) / 10,
      "Paid On Time %": b.onTimePct === null ? "" : Math.round(b.onTimePct),
      "Slowest (days)": b.slowest,
    }));
    const detail = lines.map((l) => ({
      "Customer No.": l.customer_no,
      "Customer Name": l.customer_name,
      "Invoice No.": l.invoice_no,
      "Invoice Date": fmtDate(l.invoice_date),
      "Due Date": fmtDate(l.due_date),
      "Payment No.": l.payment_no,
      "Payment Date": fmtDate(l.payment_date),
      "Amount Paid (LCY)": l.amount_lcy,
      "Days to Pay": l.days_to_pay,
      "Days After Due": l.days_late ?? "",
    }));
    if (bookType === "csv") {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(view === "summary" ? summary : detail), "Payment Days");
    } else {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "By Customer");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detail), "Payments");
    }
    XLSX.writeFile(wb, `Customer_Average_Payment_Days_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer Average Payment Days" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:calendar-time"
        title="Customer Average Payment Days"
        subtitle="How many days customers take to pay their invoices, and how that compares with the due date."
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
        <Field label="Customer(s)" wide>
          <LookupField
            value={customers.map((c) => [c.customer_code, c.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All customers"
            count={customers.length}
            onOpen={() => setCustomerModal(true)}
            onClear={() => setCustomers([])}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Customer Average Payment Days</h1>
          <p className="text-sm">
            {companyName} · Payments {periodText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Customers", value: blocks.length.toLocaleString("en-GB"), icon: "tabler:users", tone: "emerald" },
            { label: `Invoices Paid · ${overall.invoices}`, value: fmtMoney(overall.amount), icon: "tabler:file-invoice", tone: "teal" },
            { label: "Average Payment Days", value: days(overall.avgDays), icon: "tabler:calendar-time", tone: "lime" },
            {
              label: "Average vs Due Date",
              value: overall.avgLate === null ? "—" : overall.avgLate > 0.5 ? `${days(overall.avgLate)} late` : overall.avgLate < -0.5 ? `${days(-overall.avgLate)} early` : "On time",
              icon: "tabler:clock-exclamation",
              tone: overall.avgLate !== null && overall.avgLate > 0.5 ? "rose" : "amber",
            },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Working out payment days..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No invoice payments in this period." : "Set your filters and generate the report."}
          hint={
            generated
              ? `No payments allocated to invoices were made between ${periodText}. Try another period or fewer customers.`
              : "Uses payments allocated to sales invoices, by payment date. Averages are weighted by the amount paid."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-xs text-slate-500">
              Payments {periodText}
              {companyName ? ` · ${companyName}` : ""}
            </p>
            <div className="w-72">
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: "summary", label: "Summary" },
                  { value: "customer", label: "By customer" },
                ]}
              />
            </div>
          </div>

          {view === "summary" ? (
            <GroupCard icon="tabler:list-numbers" title="Average payment days by customer" subtitle={`${blocks.length} customers · slowest payers first`}>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>Customer No.</th>
                      <th className={rkTh}>Customer Name</th>
                      <th className={`${rkTh} text-right`}>Invoices Paid</th>
                      <th className={`${rkTh} text-right`}>Amount Paid (LCY)</th>
                      <th className={`${rkTh} ${rkHeadStrong} w-[220px]`}>Average Payment Days</th>
                      <th className={`${rkTh} text-center`}>Vs Due Date</th>
                      <th className={`${rkTh} text-right`}>Paid On Time</th>
                      <th className={`${rkTh} pr-5 text-right`}>Slowest</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {blocks.map((b) => (
                      <tr key={b.key} className={rkRow}>
                        <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{b.no || "—"}</td>
                        <td className="min-w-[200px] px-3 py-2 text-slate-900 dark:text-slate-100">{b.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.invoices}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(b.amount)}</td>
                        <td className="bg-emerald-100/40 px-3 py-2 dark:bg-emerald-950/20">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950/50">
                              <div
                                className={`h-full rounded-full ${b.avgDays > 60 ? "bg-rose-500" : b.avgDays > 30 ? "bg-amber-500" : "bg-gradient-to-r from-emerald-600 to-teal-500"}`}
                                style={{ width: `${Math.min(100, (b.avgDays / maxDays) * 100)}%` }}
                              />
                            </div>
                            <span className="w-16 text-right font-bold tabular-nums text-emerald-900 dark:text-emerald-200">{b.avgDays.toFixed(1)}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <LateChip value={b.avgLate} />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.onTimePct === null ? "—" : `${Math.round(b.onTimePct)}%`}</td>
                        <td className="px-3 py-2 pr-5 text-right tabular-nums">{days(b.slowest)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className={rkFootRow}>
                      <td colSpan={2} className="px-3 py-2.5 pl-5 text-right">
                        All customers
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{overall.invoices}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(overall.amount)}</td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{overall.avgDays.toFixed(1)} days</td>
                      <td className="px-3 py-2.5 text-center">
                        <LateChip value={overall.avgLate} />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{overall.onTimePct === null ? "—" : `${Math.round(overall.onTimePct)}%`}</td>
                      <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{days(overall.slowest)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </GroupCard>
          ) : (
            blocks.map((b) => (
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
                subtitle={`${b.invoices} ${b.invoices === 1 ? "invoice" : "invoices"} paid · ${fmtMoney(b.amount)}`}
                chips={[
                  ...(b.onTimePct !== null ? [{ text: `${Math.round(b.onTimePct)}% on time`, tone: "plain" as const }] : []),
                  { text: `Avg ${b.avgDays.toFixed(1)} days`, tone: b.avgDays > 60 ? ("rose" as const) : ("solid" as const) },
                ]}
                collapsed={Boolean(collapsed[b.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [b.key]: !prev[b.key] }))}
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className={rkHeadRow}>
                        <th className={`${rkTh} pl-5`}>Invoice No.</th>
                        <th className={rkTh}>Invoice Date</th>
                        <th className={rkTh}>Due Date</th>
                        <th className={rkTh}>Payment No.</th>
                        <th className={rkTh}>Payment Date</th>
                        <th className={`${rkTh} text-right`}>Amount Paid (LCY)</th>
                        <th className={`${rkTh} ${rkHeadStrong} text-right`}>Days to Pay</th>
                        <th className={`${rkTh} pr-5 text-center`}>Vs Due Date</th>
                      </tr>
                    </thead>
                    <tbody className={rkBody}>
                      {b.lines.map((l) => (
                        <tr key={l.id} className={rkRow}>
                          <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{l.invoice_no}</td>
                          <td className="whitespace-nowrap px-3 py-2">{fmtDate(l.invoice_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{fmtDate(l.due_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{l.payment_no}</td>
                          <td className="whitespace-nowrap px-3 py-2">{fmtDate(l.payment_date)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(l.amount_lcy)}</td>
                          <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                            {l.days_to_pay}
                          </td>
                          <td className="px-3 py-2 pr-5 text-center">
                            <LateChip value={l.days_late} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className={rkFootRow}>
                        <td colSpan={5} className="px-3 py-2.5 pl-5 text-right">
                          Customer Average (weighted by amount)
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(b.amount)}</td>
                        <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{b.avgDays.toFixed(1)}</td>
                        <td className="px-3 py-2.5 pr-5 text-center">
                          <LateChip value={b.avgLate} />
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </GroupCard>
            ))
          )}

          <GrandTotalPanel
            title={`Overall · payments ${periodText}`}
            items={[
              { label: "Amount Paid (LCY)", value: fmtMoney(overall.amount) },
              { label: "Average Payment Days", value: overall.avgDays.toFixed(1), tone: "text-emerald-100" },
              {
                label: "Paid On Time",
                value: overall.onTimePct === null ? "—" : `${Math.round(overall.onTimePct)}%`,
                tone: "text-amber-200",
              },
            ]}
            note="Days to pay run from the invoice date to the date of the payment allocated to it; part-payments count separately. Averages are weighted by the amount paid. Payments not allocated to an invoice are not included."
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
