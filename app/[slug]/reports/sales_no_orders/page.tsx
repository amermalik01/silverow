// app/[slug]/reports/sales_no_orders/page.tsx
// Customer With No Orders: customers who have not ordered since a date, by salesperson.

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, subMonths } from "date-fns";
import * as XLSX from "xlsx";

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

type NoOrderCustomer = {
  id: string;
  customer_no: string;
  customer_name: string;
  status: string;
  phone: string;
  email: string;
  salesperson_id: string | null;
  salesperson: string;
  last_order_no: string;
  last_order_date: string | null;
  last_order_amount: number | null;
  days_since_last_order: number | null;
  orders_before: number;
};

type Generated = { since: Date };
const NO_SALESPERSON = "No salesperson";

function SinceChip({ c }: { c: NoOrderCustomer }) {
  if (c.days_since_last_order === null)
    return <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">Never ordered</span>;
  const d = c.days_since_last_order;
  return (
    <span
      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
        d > 365
          ? "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
          : d > 180
            ? "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
      }`}
    >
      {d} days ago
    </span>
  );
}

export default function CustomersWithNoOrdersReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [sinceDate, setSinceDate] = useState<Date | undefined>(subMonths(startOfDay(new Date()), 3));
  const [salespersons, setSalespersons] = useState<Employee[]>([]);
  const [salespersonModal, setSalespersonModal] = useState(false);

  // Results
  const [rows, setRows] = useState<NoOrderCustomer[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleGenerateReport = async () => {
    if (!sinceDate) {
      setValidationError("Please choose the 'Date Since'.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("sinceDate", format(sinceDate, "yyyy-MM-dd"));
      if (salespersons.length) query.append("salespersonIds", salespersons.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/sales-no-orders?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");

      setRows(Array.isArray(json.data) ? json.data : []);
      setGenerated({ since: sinceDate });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setSinceDate(subMonths(startOfDay(new Date()), 3));
    setSalespersons([]);
    setRows([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  /* One card per salesperson */
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; name: string; rows: NoOrderCustomer[] }>();
    rows.forEach((r) => {
      const key = r.salesperson_id || NO_SALESPERSON;
      const g = map.get(key) ?? { key, name: r.salesperson || NO_SALESPERSON, rows: [] };
      g.rows.push(r);
      map.set(key, g);
    });
    return [...map.values()].sort((a, b) =>
      a.key === NO_SALESPERSON ? 1 : b.key === NO_SALESPERSON ? -1 : a.name.localeCompare(b.name),
    );
  }, [rows]);

  const stats = useMemo(() => {
    const never = rows.filter((r) => r.days_since_last_order === null).length;
    const lapsed = rows.filter((r) => r.days_since_last_order !== null);
    const avgDays = lapsed.length ? lapsed.reduce((s, r) => s + (r.days_since_last_order as number), 0) / lapsed.length : 0;
    return { never, lapsed: lapsed.length, avgDays };
  }, [rows]);

  const hasData = rows.length > 0;
  const sinceText = generated ? fmtDate(generated.since) : "";

  const exportTo = (bookType: "xlsx" | "csv") => {
    const data = rows.map((r) => ({
      Salesperson: r.salesperson || NO_SALESPERSON,
      "Customer No.": r.customer_no,
      "Customer Name": r.customer_name,
      Phone: r.phone,
      Email: r.email,
      "Orders Before": r.orders_before,
      "Last Order No.": r.last_order_no,
      "Last Order Date": fmtDate(r.last_order_date),
      "Last Order Amount (LCY)": r.last_order_amount ?? "",
      "Days Since Last Order": r.days_since_last_order ?? "Never ordered",
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "No Orders");
    XLSX.writeFile(wb, `Customers_With_No_Orders_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer With No Orders" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:user-off"
        title="Customer With No Orders"
        subtitle="Active customers who have not placed a sales order since a date, by salesperson."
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
        <Field label="Date Since" required>
          <DatePicker
            value={sinceDate}
            onChange={(d) => {
              setSinceDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Salesperson(s)" wide>
          <LookupField
            value={salespersons.map((s) => [s.employee_code, s.display_name].filter(Boolean).join(" - ")).join("; ")}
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
          <h1 className="text-xl font-bold">Customer With No Orders</h1>
          <p className="text-sm">
            {companyName} · No orders since {sinceText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Customers With No Orders", value: rows.length.toLocaleString("en-GB"), icon: "tabler:user-off", tone: "emerald" },
            { label: "Lapsed (ordered before)", value: stats.lapsed.toLocaleString("en-GB"), icon: "tabler:history", tone: "amber" },
            { label: "Never Ordered", value: stats.never.toLocaleString("en-GB"), icon: "tabler:user-question", tone: "rose" },
            { label: "Avg Days Since Last Order", value: stats.lapsed ? Math.round(stats.avgDays).toLocaleString("en-GB") : "—", icon: "tabler:calendar-time", tone: "teal" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Finding customers with no orders..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? `Every customer has ordered since ${sinceText}.` : "Choose a date and generate the report."}
          hint={
            generated
              ? "No active customers without a sales order for these filters."
              : "Lists active customers with no sales order dated on or after the date, with their last order before it."
          }
        />
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <GroupCard
              key={g.key}
              icon="tabler:user-star"
              title={g.name}
              subtitle={`${g.rows.length} ${g.rows.length === 1 ? "customer" : "customers"} with no orders since ${sinceText}`}
              chips={[
                { text: `${g.rows.filter((r) => r.days_since_last_order === null).length} never ordered`, tone: "plain" },
                { text: `${g.rows.length} customers`, tone: "solid" },
              ]}
              collapsed={Boolean(collapsed[g.key])}
              onToggle={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>Customer No.</th>
                      <th className={rkTh}>Customer Name</th>
                      <th className={rkTh}>Phone</th>
                      <th className={rkTh}>Email</th>
                      <th className={`${rkTh} text-right`}>Orders Before</th>
                      <th className={rkTh}>Last Order No.</th>
                      <th className={`${rkTh} ${rkHeadStrong}`}>Last Order Date</th>
                      <th className={`${rkTh} text-right`}>Last Order (LCY)</th>
                      <th className={`${rkTh} pr-5 text-center`}>Last Ordered</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {g.rows.map((r) => (
                      <tr key={r.id} className={rkRow}>
                        <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{r.customer_no || "—"}</td>
                        <td className="min-w-[180px] px-3 py-2 text-slate-900 dark:text-slate-100">{r.customer_name}</td>
                        <td className="whitespace-nowrap px-3 py-2">{r.phone || "—"}</td>
                        <td className="px-3 py-2">{r.email ? <a href={`mailto:${r.email}`} className="text-emerald-700 hover:underline dark:text-emerald-400">{r.email}</a> : "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.orders_before || "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono">{r.last_order_no || "—"}</td>
                        <td className="whitespace-nowrap bg-emerald-100/40 px-3 py-2 font-semibold dark:bg-emerald-950/20">{fmtDate(r.last_order_date)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.last_order_amount === null ? "—" : fmtMoney(r.last_order_amount)}</td>
                        <td className="px-3 py-2 pr-5 text-center">
                          <SinceChip c={r} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GroupCard>
          ))}

          <GrandTotalPanel
            title={`No orders since ${sinceText}`}
            items={[
              { label: "Customers", value: rows.length.toLocaleString("en-GB"), tone: "text-emerald-100" },
              { label: "Lapsed customers", value: stats.lapsed.toLocaleString("en-GB"), tone: "text-amber-200" },
              { label: "Never ordered", value: stats.never.toLocaleString("en-GB"), tone: "text-rose-200" },
            ]}
            note="Active customers with no sales order (other than cancelled ones) dated on or after the date. Salesperson is the one set on the customer card. 'Last Ordered' counts days up to today."
          />
        </div>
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
