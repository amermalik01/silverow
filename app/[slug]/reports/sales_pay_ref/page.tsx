// app/[slug]/reports/sales_pay_ref/page.tsx
// Payments and Refunds from Customers.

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
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Entry = {
  id: string;
  doc_type: "Payment" | "Refund";
  doc_no: string;
  journal_no: string;
  posting_date: string;
  description: string;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  currency_code: string;
  exchange_rate: number;
  amount_fcy: number;
  amount_lcy: number;
  allocated_lcy: number;
  unallocated_lcy: number;
  is_open: boolean;
  bank_account: string;
  payment_method: string;
};

type DocFilter = "payment" | "refund" | "both";
type Generated = { from: Date; to: Date; docType: DocFilter };

type CustomerBlock = {
  key: string;
  no: string;
  name: string;
  entries: Entry[];
  payments: number;
  refunds: number;
  paymentCount: number;
  refundCount: number;
  unallocated: number;
};

const isRefund = (e: Entry) => e.doc_type === "Refund";
/** Money in its own currency, e.g. "€1,250.00". */
const fmtCur = (v: number, code: string) => {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: code || "GBP" }).format(v);
  } catch {
    return `${code} ${fmtMoney(v)}`;
  }
};

function TypeChip({ e }: { e: Entry }) {
  return isRefund(e) ? (
    <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">Refund</span>
  ) : (
    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">Payment</span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CustomerPaymentsAndRefundsReport() {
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
  const [docType, setDocType] = useState<DocFilter>("both");

  // Results
  const [entries, setEntries] = useState<Entry[]>([]);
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
      query.append("documentType", docType);
      if (customers.length) query.append("customerIds", customers.map((c) => c.id).join(","));

      const res = await fetch(`/api/reports/sales-pay-ref?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");

      setEntries(Array.isArray(json.data) ? json.data : []);
      setGenerated({ from: fromDate, to: toDate, docType });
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
    setDocType("both");
    setEntries([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const blocks = useMemo(() => {
    const map = new Map<string, CustomerBlock>();
    entries.forEach((e) => {
      const key = e.customer_id || e.customer_name;
      const b =
        map.get(key) ??
        ({ key, no: e.customer_no, name: e.customer_name, entries: [], payments: 0, refunds: 0, paymentCount: 0, refundCount: 0, unallocated: 0 } as CustomerBlock);
      b.entries.push(e);
      if (isRefund(e)) {
        b.refunds += e.amount_lcy;
        b.refundCount += 1;
      } else {
        b.payments += e.amount_lcy;
        b.paymentCount += 1;
      }
      b.unallocated += e.unallocated_lcy;
      map.set(key, b);
    });
    return [...map.values()];
  }, [entries]);

  const totals = useMemo(
    () =>
      blocks.reduce(
        (acc, b) => ({
          payments: acc.payments + b.payments,
          refunds: acc.refunds + b.refunds,
          paymentCount: acc.paymentCount + b.paymentCount,
          refundCount: acc.refundCount + b.refundCount,
          unallocated: acc.unallocated + b.unallocated,
        }),
        { payments: 0, refunds: 0, paymentCount: 0, refundCount: 0, unallocated: 0 },
      ),
    [blocks],
  );

  const hasData = entries.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const net = totals.payments - totals.refunds;
  const typeText = generated?.docType === "payment" ? "payments" : generated?.docType === "refund" ? "refunds" : "payments and refunds";

  const exportTo = (bookType: "xlsx" | "csv") => {
    const rows = entries.map((e) => ({
      "Customer No.": e.customer_no,
      "Customer Name": e.customer_name,
      "Posting Date": fmtDate(e.posting_date),
      "Doc. Type": e.doc_type,
      "Doc. No.": e.doc_no,
      "Journal No.": e.journal_no,
      "Bank Account": e.bank_account,
      "Payment Method": e.payment_method,
      Description: e.description,
      Currency: e.currency_code,
      Amount: e.amount_fcy,
      "Amount (LCY)": e.amount_lcy,
      "Allocated (LCY)": e.allocated_lcy,
      "Unallocated (LCY)": e.unallocated_lcy,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Payments & Refunds");
    XLSX.writeFile(wb, `Customer_Payments_Refunds_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Payments and Refunds from Customers" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:cash-banknote"
        title="Payments and Refunds from Customers"
        subtitle="Money received from and refunded to customers, with the bank account used and what is still unallocated."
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
        <Field label="Document Type">
          <Segmented
            value={docType}
            onChange={setDocType}
            options={[
              { value: "payment", label: "Payment" },
              { value: "refund", label: "Refund" },
              { value: "both", label: "Both" },
            ]}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Payments and Refunds from Customers</h1>
          <p className="text-sm">
            {companyName} · {periodText} · {typeText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Customers", value: blocks.length.toLocaleString("en-GB"), icon: "tabler:users", tone: "emerald" },
            { label: `Payments · ${totals.paymentCount}`, value: fmtMoney(totals.payments), icon: "tabler:arrow-down-left", tone: "teal" },
            { label: `Refunds · ${totals.refundCount}`, value: fmtMoney(totals.refunds), icon: "tabler:arrow-up-right", tone: "rose" },
            { label: "Unallocated", value: fmtMoney(totals.unallocated), icon: "tabler:clock-dollar", tone: "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Collecting payments and refunds..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? `No ${typeText} for these filters.` : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing was received or refunded between ${periodText}. Try another period or fewer customers.`
              : "Lists each customer's payments and refunds with the bank account, payment method and allocation."
          }
        />
      ) : (
        <div className="space-y-4">
          {blocks.map((b) => (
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
              subtitle={`${periodText} · ${b.paymentCount} ${b.paymentCount === 1 ? "payment" : "payments"}${
                b.refundCount ? ` · ${b.refundCount} ${b.refundCount === 1 ? "refund" : "refunds"}` : ""
              }`}
              chips={[
                ...(b.unallocated > 0.004 ? [{ text: `Unallocated ${fmtMoney(b.unallocated)}`, tone: "amber" as const }] : []),
                ...(b.refunds ? [{ text: `Refunds ${fmtMoney(b.refunds)}`, tone: "rose" as const }] : []),
                { text: `Received ${fmtMoney(b.payments)}`, tone: "solid" as const },
              ]}
              collapsed={Boolean(collapsed[b.key])}
              onToggle={() => setCollapsed((prev) => ({ ...prev, [b.key]: !prev[b.key] }))}
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>Posting Date</th>
                      <th className={rkTh}>Doc. Type</th>
                      <th className={rkTh}>Doc. No.</th>
                      <th className={rkTh}>Bank Account</th>
                      <th className={rkTh}>Payment Method</th>
                      <th className={rkTh}>Description</th>
                      <th className={`${rkTh} text-right`}>Amount</th>
                      <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount (LCY)</th>
                      <th className={`${rkTh} text-right`}>Allocated (LCY)</th>
                      <th className={`${rkTh} pr-5 text-right`}>Unallocated (LCY)</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {b.entries.map((e) => (
                      <tr key={e.id} className={rkRow}>
                        <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(e.posting_date)}</td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <TypeChip e={e} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400" title={e.journal_no ? `Journal ${e.journal_no}` : undefined}>
                          {e.doc_no}
                        </td>
                        <td className="min-w-[150px] px-3 py-2">{e.bank_account || "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2">{e.payment_method || "—"}</td>
                        <td className="min-w-[160px] px-3 py-2 text-slate-600 dark:text-slate-300">{e.description || "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtCur(e.amount_fcy, e.currency_code)}</td>
                        <td
                          className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${
                            isRefund(e) ? "text-rose-600 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"
                          }`}
                        >
                          {isRefund(e) ? `(${fmtMoney(e.amount_lcy)})` : fmtMoney(e.amount_lcy)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(e.allocated_lcy, { dash: true })}</td>
                        <td className={`px-3 py-2 pr-5 text-right font-semibold tabular-nums ${e.unallocated_lcy > 0.004 ? "text-amber-700 dark:text-amber-400" : "text-slate-400"}`}>
                          {fmtMoney(e.unallocated_lcy, { dash: true })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className={rkFootRow}>
                      <td colSpan={7} className="px-3 py-2.5 pl-5 text-right">
                        Net Received (payments less refunds)
                      </td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(b.payments - b.refunds)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(b.entries.reduce((s, e) => s + e.allocated_lcy, 0), { dash: true })}</td>
                      <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(b.unallocated, { dash: true })}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </GroupCard>
          ))}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: `Payments (${totals.paymentCount})`, value: fmtMoney(totals.payments), tone: "text-emerald-100" },
              { label: `Refunds (${totals.refundCount})`, value: fmtMoney(totals.refunds), tone: "text-rose-200" },
              { label: "Net Received", value: fmtMoney(net), tone: "text-emerald-100" },
            ]}
            note={`Amounts in local currency from the customer ledger. ${fmtMoney(totals.unallocated)} is not yet allocated to invoices or credit notes.`}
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
