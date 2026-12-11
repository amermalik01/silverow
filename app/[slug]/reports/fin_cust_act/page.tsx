// app/[slug]/reports/fin_cust_act/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import CustomerLookupModal, {
  CustomerLookupItem,
} from "@/app/components/shared/modals/CustomerLookupModal";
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

type ReportLineItem = {
  id: string;
  posting_date: string;
  due_date: string | null;
  document_type: string;
  document_no: string;
  description: string;
  vendor_no: string;
  vendor_name: string;
  currency_code: string;
  exchange_rate: number;
  original_amount_fcy: number;
  remaining_amount_fcy: number;
  amount_lcy: number;
  remaining_amount_lcy: number;
  is_open: boolean;
  on_hold: boolean;
  on_hold_reason: string;
};

type DateBasis = "By Posting Date" | "By Due Date" | "By Created Date";
type StatusFilter = "all" | "open" | "closed";
type Generated = { from: Date; to: Date; basis: DateBasis; documentType: string };

const LCY = "GBP";

const isOpenRow = (row: ReportLineItem) => row.document_type !== "FX_VARIANCE" && row.is_open;

function StatusBadge({ row }: { row: ReportLineItem }) {
  if (row.on_hold) {
    return (
      <span
        title={row.on_hold_reason || "On hold"}
        className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
      >
        On hold
      </span>
    );
  }
  return isOpenRow(row) ? (
    <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
      Open
    </span>
  ) : (
    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
      Closed
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CustomerActivityReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [reportType, setReportType] = useState<DateBasis>("By Posting Date");
  const [documentType, setDocumentType] = useState("All");
  const [selectedCustomers, setSelectedCustomers] = useState<CustomerLookupItem[]>([]);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [showMore, setShowMore] = useState(true);

  // Results
  const [reportData, setReportData] = useState<ReportLineItem[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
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
      query.append("reportType", reportType);
      query.append("documentType", documentType);
      if (selectedCustomers.length) query.append("customerIds", selectedCustomers.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/customer-activity?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the customer activity report.");

      setReportData(json.data || []);
      setGenerated({ from: fromDate, to: toDate, basis: reportType, documentType });
      setCollapsed({});
      setStatus("all");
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
    setReportType("By Posting Date");
    setDocumentType("All");
    setSelectedCustomers([]);
    setReportData([]);
    setGenerated(null);
    setStatus("all");
    setValidationError(null);
    setLoadError(null);
  };

  /* Status filter (applied to the generated rows) */
  const rows = useMemo(
    () =>
      reportData.filter((r) => (status === "open" ? isOpenRow(r) : status === "closed" ? !isOpenRow(r) : true)),
    [reportData, status],
  );

  /* Grouped by customer */
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; vendor_no: string; vendor_name: string; rows: ReportLineItem[] }>();
    rows.forEach((r) => {
      const key = r.vendor_no || r.vendor_name;
      const g = map.get(key) ?? { key, vendor_no: r.vendor_no, vendor_name: r.vendor_name, rows: [] };
      g.rows.push(r);
      map.set(key, g);
    });
    return [...map.values()];
  }, [rows]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          amount: acc.amount + Number(r.amount_lcy || 0),
          remaining: acc.remaining + Number(r.remaining_amount_lcy || 0),
          open: acc.open + (isOpenRow(r) ? 1 : 0),
          onHold: acc.onHold + (r.on_hold ? 1 : 0),
        }),
        { amount: 0, remaining: 0, open: 0, onHold: 0 },
      ),
    [rows],
  );

  const hasData = reportData.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const basisText = generated?.basis.replace("By ", "").toLowerCase() ?? "";

  const exportRows = () =>
    rows.map((row) => ({
      "Posting Date": fmtDate(row.posting_date),
      "Doc Type": docLabel(row.document_type),
      "Doc No": row.document_no,
      "Customer No": row.vendor_no,
      "Customer Name": row.vendor_name,
      "Due Date": fmtDate(row.due_date),
      CCY: row.currency_code,
      "Amount (FCY)": row.currency_code !== LCY ? row.original_amount_fcy : "",
      "Remaining (FCY)": row.currency_code !== LCY ? row.remaining_amount_fcy : "",
      "Amount (LCY)": row.amount_lcy,
      "Remaining (LCY)": row.remaining_amount_lcy,
      Status: row.on_hold ? "On hold" : isOpenRow(row) ? "Open" : "Closed",
    }));

  const exportTo = (bookType: "xlsx" | "csv") => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows()), "Customer Activity");
    XLSX.writeFile(workbook, `Customer_Activity_Report_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer Activity Report" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:activity"
        title="Customer Activity Report"
        subtitle="Ledger activity and open amounts per customer over a period."
        canExport={rows.length > 0}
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
          <Field label="Customer(s)" wide>
            <LookupField
              value={selectedCustomers.map((s) => [s.customer_code, s.name].filter(Boolean).join(" - ")).join("; ")}
              placeholder="All customers"
              count={selectedCustomers.length}
              onOpen={() => setCustomerModalOpen(true)}
              onClear={() => setSelectedCustomers([])}
            />
          </Field>
        }
      >
        <Field label="From Date" required>
          <DatePicker
            value={fromDate}
            onChange={(d) => {
              setFromDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="To Date" required>
          <DatePicker
            value={toDate}
            onChange={(d) => {
              setToDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Dates By">
          <Segmented
            value={reportType}
            onChange={setReportType}
            options={[
              { value: "By Posting Date", label: "Posting" },
              { value: "By Due Date", label: "Due" },
              { value: "By Created Date", label: "Created" },
            ]}
          />
        </Field>
        <Field label="Documents">
          <select value={documentType} onChange={(e) => setDocumentType(e.target.value)} className={rkInput}>
            <option value="All">All documents</option>
            <option value="Sales Invoices">Sales invoices</option>
            <option value="Credit Notes">Credit notes</option>
            <option value="Payments">Payments &amp; refunds</option>
            <option value="Journals">Journals &amp; FX adjustments</option>
          </select>
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Customer Activity Report</h1>
          <p className="text-sm">
            {companyName} · {periodText} (by {basisText})
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            {
              label: "Entries / Customers",
              value: `${rows.length.toLocaleString("en-GB")} / ${groups.length.toLocaleString("en-GB")}`,
              icon: "tabler:list-details",
              tone: "emerald",
            },
            { label: "Amount (LCY)", value: fmtMoney(totals.amount), icon: "tabler:coins", tone: "lime" },
            { label: "Remaining (LCY)", value: fmtMoney(totals.remaining), icon: "tabler:hourglass", tone: "amber" },
            {
              label: totals.onHold ? "Open / On hold" : "Open entries",
              value: totals.onHold ? `${totals.open} / ${totals.onHold}` : totals.open.toLocaleString("en-GB"),
              icon: totals.onHold ? "tabler:hand-stop" : "tabler:folder-open",
              tone: totals.onHold ? "rose" : "teal",
            },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating customer activity..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No customer activity for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing found between ${periodText}. Try another period or fewer filters.`
              : "Entries are grouped by customer with amount and remaining totals for each one."
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Status quick filter */}
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-xs text-slate-500">
              {periodText} · by {basisText}
              {generated && generated.documentType !== "All" ? ` · ${generated.documentType}` : ""}
            </p>
            <div className="w-64">
              <Segmented
                value={status}
                onChange={setStatus}
                options={[
                  { value: "all", label: "All" },
                  { value: "open", label: "Open" },
                  { value: "closed", label: "Closed" },
                ]}
              />
            </div>
          </div>

          {groups.length === 0 ? (
            <ReportEmpty title="No entries with this status." hint="Pick another status above." />
          ) : (
            groups.map((g) => {
              const isCollapsed = Boolean(collapsed[g.key]);
              const amount = g.rows.reduce((s, r) => s + Number(r.amount_lcy || 0), 0);
              const remaining = g.rows.reduce((s, r) => s + Number(r.remaining_amount_lcy || 0), 0);
              const openCount = g.rows.filter(isOpenRow).length;
              return (
                <GroupCard
                  key={g.key}
                  icon="tabler:user"
                  title={
                    <>
                      <span className="font-mono text-emerald-800 dark:text-emerald-400">{g.vendor_no}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {g.vendor_name}
                    </>
                  }
                  subtitle={`${g.rows.length} ${g.rows.length === 1 ? "entry" : "entries"} · ${openCount} open${
                    companyName ? ` · ${companyName}` : ""
                  }`}
                  chips={[
                    { text: `Amount ${fmtMoney(amount)}`, tone: "teal" },
                    { text: `Remaining ${fmtMoney(remaining)}`, tone: remaining !== 0 ? "solid" : "plain" },
                  ]}
                  collapsed={isCollapsed}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                >
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className={rkHeadRow}>
                        <th className={`${rkTh} pl-5`}>Posting Date</th>
                        <th className={rkTh}>Doc Type</th>
                        <th className={rkTh}>Doc No.</th>
                        <th className={rkTh}>Due Date</th>
                        <th className={`${rkTh} text-center`}>Cur.</th>
                        <th className={`${rkTh} text-right`}>Amount (FCY)</th>
                        <th className={`${rkTh} text-right`}>Remaining (FCY)</th>
                        <th className={`${rkTh} text-right`}>Amount (LCY)</th>
                        <th className={`${rkTh} ${rkHeadStrong} text-right`}>Remaining (LCY)</th>
                        <th className={`${rkTh} pr-5 text-center`}>Status</th>
                      </tr>
                    </thead>
                    <tbody className={rkBody}>
                      {g.rows.map((row) => {
                        const fcy = row.currency_code !== LCY;
                        return (
                          <tr key={row.id} className={rkRow}>
                            <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(row.posting_date)}</td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {docLabel(row.document_type)}
                              </span>
                            </td>
                            <td
                              className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400"
                              title={row.description || undefined}
                            >
                              {row.document_no || "—"}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">{fmtDate(row.due_date)}</td>
                            <td className="px-3 py-2 text-center">
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {row.currency_code}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                              {fcy ? fmtMoney(row.original_amount_fcy) : "—"}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                              {fcy ? fmtMoney(row.remaining_amount_fcy) : "—"}
                            </td>
                            <td
                              className={`px-3 py-2 text-right tabular-nums ${
                                Number(row.amount_lcy) < 0 ? "text-rose-600 dark:text-rose-400" : ""
                              }`}
                            >
                              {fmtMoney(row.amount_lcy)}
                            </td>
                            <td
                              className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${
                                Number(row.remaining_amount_lcy) < 0
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-emerald-800 dark:text-emerald-400"
                              }`}
                            >
                              {fmtMoney(row.remaining_amount_lcy, { dash: true })}
                            </td>
                            <td className="px-3 py-2 pr-5 text-center">
                              <StatusBadge row={row} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className={rkFootRow}>
                        <td colSpan={7} className="px-3 py-2.5 pl-5 text-right">
                          Customer Total
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(amount)}</td>
                        <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(remaining)}</td>
                        <td className="px-3 py-2.5 pr-5" />
                      </tr>
                    </tfoot>
                  </table>
                </GroupCard>
              );
            })
          )}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Entries", value: rows.length.toLocaleString("en-GB") },
              { label: "Open entries", value: totals.open.toLocaleString("en-GB"), tone: "text-amber-200" },
              { label: "Amount (LCY)", value: fmtMoney(totals.amount), tone: "text-emerald-100" },
              { label: "Remaining (LCY)", value: fmtMoney(totals.remaining) },
            ]}
          />
        </div>
      )}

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
