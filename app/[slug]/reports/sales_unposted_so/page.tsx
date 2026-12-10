// app/[slug]/reports/sales_unposted_so/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import OrderStageLookupModal, { OrderStageItem } from "@/app/components/shared/modals/OrderStageLookupModal";
import SalespersonLookupModal, { Employee } from "@/app/components/shared/modals/SalespersonLookupModal";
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

type ReportLineItem = {
  id: string;
  order_date: string;
  order_no: string;
  cust_no: string;
  customer_name: string;
  salesperson: string | null;
  req_delivery_date: string | null;
  delivery_date: string | null;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
  order_stage: string;
};

type DateBasis = "By Order Date" | "By Posting Date" | "By Delivery Date";
type GroupBy = "list" | "customer" | "stage";
type Generated = { from: Date; to: Date; basis: DateBasis };

const STAGE_TONES = [
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300",
  "bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  "bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300",
  "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300",
];

const stageTone = (name: string) => {
  let h = 0;
  for (const c of name || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return STAGE_TONES[h % STAGE_TONES.length];
};

function StageChip({ name }: { name: string }) {
  return (
    <span className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold ${stageTone(name)}`}>{name || "—"}</span>
  );
}

/** Not delivered yet and the requested delivery date has passed. */
const isLate = (r: ReportLineItem) =>
  !r.delivery_date && Boolean(r.req_delivery_date) && new Date(r.req_delivery_date as string) < startOfDay(new Date());

const employeeLabel = (e: Employee) => [e.employee_code, e.display_name].filter(Boolean).join(" - ");

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function UnpostedSalesOrdersReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [reportType, setReportType] = useState<DateBasis>("By Order Date");
  const [selectedCustomers, setSelectedCustomers] = useState<CustomerLookupItem[]>([]);
  const [selectedSalespersons, setSelectedSalespersons] = useState<Employee[]>([]);
  const [selectedStages, setSelectedStages] = useState<OrderStageItem[]>([]);
  const [showMore, setShowMore] = useState(true);

  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [salespersonModalOpen, setSalespersonModalOpen] = useState(false);
  const [stageModalOpen, setStageModalOpen] = useState(false);

  // Results
  const [reportData, setReportData] = useState<ReportLineItem[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [groupBy, setGroupBy] = useState<GroupBy>("list");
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
      if (selectedCustomers.length) query.append("customerIds", selectedCustomers.map((c) => c.id).join(","));
      if (selectedSalespersons.length) query.append("salespersonIds", selectedSalespersons.map((s) => s.id).join(","));
      if (selectedStages.length) query.append("orderStageIds", selectedStages.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/unposted-sales-orders?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the unposted sales orders report.");

      setReportData(json.data || []);
      setGenerated({ from: fromDate, to: toDate, basis: reportType });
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
    setReportType("By Order Date");
    setSelectedCustomers([]);
    setSelectedSalespersons([]);
    setSelectedStages([]);
    setReportData([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const totals = useMemo(
    () => ({
      excl: reportData.reduce((s, r) => s + Number(r.amount_lcy || 0), 0),
      incl: reportData.reduce((s, r) => s + Number(r.amount_incl_vat_lcy || 0), 0),
      customers: new Set(reportData.map((r) => r.cust_no || r.customer_name)).size,
      late: reportData.filter(isLate).length,
    }),
    [reportData],
  );

  const groups = useMemo(() => {
    if (groupBy === "list") return [];
    const map = new Map<string, { key: string; title: string; sub: string; rows: ReportLineItem[] }>();
    reportData.forEach((r) => {
      const key = groupBy === "customer" ? r.cust_no || r.customer_name : r.order_stage || "No stage";
      const g = map.get(key) ?? {
        key,
        title: groupBy === "customer" ? r.customer_name : r.order_stage || "No stage",
        sub: groupBy === "customer" ? r.cust_no : "",
        rows: [],
      };
      g.rows.push(r);
      map.set(key, g);
    });
    return [...map.values()].sort(
      (a, b) =>
        b.rows.reduce((s, r) => s + Number(r.amount_lcy || 0), 0) - a.rows.reduce((s, r) => s + Number(r.amount_lcy || 0), 0),
    );
  }, [reportData, groupBy]);

  const hasData = reportData.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const basisText = generated?.basis.replace("By ", "").toLowerCase() ?? "";

  const exportRows = () =>
    reportData.map((r) => ({
      "Order Date": fmtDate(r.order_date),
      "Order No": r.order_no,
      "Cust No": r.cust_no,
      "Customer Name": r.customer_name,
      Salesperson: r.salesperson || "",
      "Req. Delivery Date": fmtDate(r.req_delivery_date),
      "Delivery Date": fmtDate(r.delivery_date),
      "Amount (LCY)": r.amount_lcy,
      "Amount Incl. VAT (LCY)": r.amount_incl_vat_lcy,
      "Order Stage": r.order_stage,
    }));

  const exportTo = (bookType: "xlsx" | "csv") => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows()), "Unposted SOs");
    XLSX.writeFile(workbook, `Unposted_Sales_Orders_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  const renderOrdersTable = (rows: ReportLineItem[], footLabel: string) => {
    const excl = rows.reduce((s, r) => s + Number(r.amount_lcy || 0), 0);
    const incl = rows.reduce((s, r) => s + Number(r.amount_incl_vat_lcy || 0), 0);
    return (
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className={rkHeadRow}>
            <th className={`${rkTh} pl-5`}>Order No.</th>
            <th className={rkTh}>Order Date</th>
            <th className={rkTh}>Customer</th>
            <th className={rkTh}>Salesperson</th>
            <th className={rkTh}>Req. Delivery</th>
            <th className={rkTh}>Delivered</th>
            <th className={`${rkTh} text-center`}>Stage</th>
            <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount (LCY)</th>
            <th className={`${rkTh} pr-5 text-right`}>Incl. VAT (LCY)</th>
          </tr>
        </thead>
        <tbody className={rkBody}>
          {rows.map((r) => (
            <tr key={r.id} className={rkRow}>
              <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                {r.order_no}
              </td>
              <td className="whitespace-nowrap px-3 py-2">{fmtDate(r.order_date)}</td>
              <td className="min-w-[180px] px-3 py-2">
                <span className="block text-slate-900 dark:text-slate-100">{r.customer_name}</span>
                <span className="block font-mono text-[10px] text-slate-400">{r.cust_no}</span>
              </td>
              <td className="px-3 py-2">{r.salesperson || "—"}</td>
              <td className="whitespace-nowrap px-3 py-2">
                {fmtDate(r.req_delivery_date)}
                {isLate(r) && (
                  <span className="ml-1.5 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                    Late
                  </span>
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-2">
                {r.delivery_date ? (
                  fmtDate(r.delivery_date)
                ) : (
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800">
                    Not yet
                  </span>
                )}
              </td>
              <td className="px-3 py-2 text-center">
                <StageChip name={r.order_stage} />
              </td>
              <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                {fmtMoney(r.amount_lcy)}
              </td>
              <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{fmtMoney(r.amount_incl_vat_lcy)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={rkFootRow}>
            <td colSpan={7} className="px-3 py-2.5 pl-5 text-right">
              {footLabel}
            </td>
            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(excl)}</td>
            <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(incl)}</td>
          </tr>
        </tfoot>
      </table>
    );
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Unposted Sales Orders" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:shopping-cart"
        title="Unposted Sales Orders"
        subtitle="Sales orders not yet invoiced and posted, with their open value."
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
            <Field label="Salesperson(s)">
              <LookupField
                value={selectedSalespersons.map(employeeLabel).join("; ")}
                placeholder="All salespersons"
                count={selectedSalespersons.length}
                onOpen={() => setSalespersonModalOpen(true)}
                onClear={() => setSelectedSalespersons([])}
              />
            </Field>
            <Field label="Order Stage(s)">
              <LookupField
                value={selectedStages.map((s) => s.name).join("; ")}
                placeholder="All stages"
                count={selectedStages.length}
                onOpen={() => setStageModalOpen(true)}
                onClear={() => setSelectedStages([])}
              />
            </Field>
          </>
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
              { value: "By Order Date", label: "Order" },
              { value: "By Posting Date", label: "Posting" },
              { value: "By Delivery Date", label: "Delivery" },
            ]}
          />
        </Field>
        <Field label="Customer(s)">
          <LookupField
            value={selectedCustomers.map((c) => c.name).join("; ")}
            placeholder="All customers"
            count={selectedCustomers.length}
            onOpen={() => setCustomerModalOpen(true)}
            onClear={() => setSelectedCustomers([])}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Unposted Sales Orders</h1>
          <p className="text-sm">
            {companyName} · {periodText} (by {basisText})
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Open Orders", value: reportData.length.toLocaleString("en-GB"), icon: "tabler:shopping-cart", tone: "emerald" },
            { label: "Customers", value: totals.customers.toLocaleString("en-GB"), icon: "tabler:users", tone: "teal" },
            { label: "Amount (LCY)", value: fmtMoney(totals.excl), icon: "tabler:coins", tone: "lime" },
            totals.late
              ? { label: "Late for delivery", value: `${totals.late} ${totals.late === 1 ? "order" : "orders"}`, icon: "tabler:truck-off", tone: "rose" }
              : { label: "Amount Incl. VAT", value: fmtMoney(totals.incl), icon: "tabler:receipt-tax", tone: "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating unposted sales orders..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No unposted sales orders for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing open between ${periodText}. Try another period or fewer filters.`
              : "Show the orders as one list, or grouped by customer or by order stage."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-xs text-slate-500">
              {periodText} · by {basisText}
            </p>
            <div className="w-80">
              <Segmented
                value={groupBy}
                onChange={setGroupBy}
                options={[
                  { value: "list", label: "List" },
                  { value: "customer", label: "By customer" },
                  { value: "stage", label: "By stage" },
                ]}
              />
            </div>
          </div>

          {groupBy === "list" ? (
            <GroupCard
              icon="tabler:shopping-cart"
              title="Unposted sales orders"
              subtitle={`${periodText} · ${reportData.length} ${reportData.length === 1 ? "order" : "orders"}${
                companyName ? ` · ${companyName}` : ""
              }`}
            >
              {renderOrdersTable(reportData, "Total")}
            </GroupCard>
          ) : (
            groups.map((g) => {
              const excl = g.rows.reduce((s, r) => s + Number(r.amount_lcy || 0), 0);
              return (
                <GroupCard
                  key={g.key}
                  icon={groupBy === "customer" ? "tabler:user" : "tabler:list-check"}
                  title={
                    groupBy === "customer" ? (
                      <>
                        <span className="font-mono text-emerald-800 dark:text-emerald-400">{g.sub}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        {g.title}
                      </>
                    ) : (
                      g.title
                    )
                  }
                  subtitle={`${g.rows.length} ${g.rows.length === 1 ? "order" : "orders"}`}
                  chips={[{ text: `Amount ${fmtMoney(excl)}`, tone: "solid" }]}
                  collapsed={Boolean(collapsed[g.key])}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                >
                  {renderOrdersTable(g.rows, groupBy === "customer" ? "Customer Total" : "Stage Total")}
                </GroupCard>
              );
            })
          )}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Open Orders", value: reportData.length.toLocaleString("en-GB") },
              { label: "VAT (LCY)", value: fmtMoney(totals.incl - totals.excl), tone: "text-amber-200" },
              { label: "Amount Incl. VAT (LCY)", value: fmtMoney(totals.incl), tone: "text-emerald-100" },
              { label: "Amount Excl. VAT (LCY)", value: fmtMoney(totals.excl) },
            ]}
          />
        </div>
      )}

      {stageModalOpen && (
        <OrderStageLookupModal
          open={stageModalOpen}
          onClose={() => setStageModalOpen(false)}
          stageType="sales_order"
          multiple={true}
          onSelect={(stage: OrderStageItem) => setSelectedStages([stage])}
          onSelectMultiple={(stages: OrderStageItem[]) => setSelectedStages(stages)}
        />
      )}
      {salespersonModalOpen && (
        <SalespersonLookupModal
          open={salespersonModalOpen}
          onClose={() => setSalespersonModalOpen(false)}
          multiple={true}
          onSelectMultiple={(salespersons: Employee[]) => setSelectedSalespersons(salespersons)}
        />
      )}
      {customerModalOpen && (
        <CustomerLookupModal
          open={customerModalOpen}
          onClose={() => setCustomerModalOpen(false)}
          multiple={true}
          onSelectMultiple={(customers: CustomerLookupItem[]) => setSelectedCustomers(customers)}
        />
      )}
    </div>
  );
}
