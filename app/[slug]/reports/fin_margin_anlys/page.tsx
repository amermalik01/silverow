// app/[slug]/reports/fin_margin_anlys/page.tsx
// Item(s) Sales Margin Analysis: profit per item from posted sales invoices.

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfMonth, startOfDay } from "date-fns";
import * as XLSX from "xlsx";

import ItemLookupModal, { ItemLookupRecord } from "@/app/components/shared/modals/ItemLookupModal";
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

type MarginEntry = {
  id: string;
  posting_date: string;
  doc_type: string;
  doc_no: string;
  customer_name: string;
  salesperson: string;
  quantity: number;
  uom: string;
  unit_price: number;
  unit_cost: number;
  cost_source: "shipment" | "standard";
  sales_lcy: number;
  promotion_lcy: number;
  cost_lcy: number;
  profit_before: number;
  profit_after: number;
};

type MarginGroup = {
  item_id: string;
  item_no: string;
  description: string;
  total_qty: number;
  total_sales_lcy: number;
  total_promotion_lcy: number;
  total_cost_lcy: number;
  total_profit_before: number;
  total_profit_after: number;
  standard_cost_lines: number;
  entries: MarginEntry[];
};

type ReportMode = "Summary" | "Detailed";
type Generated = { mode: ReportMode; from: Date; to: Date };

const fmtQty = (n: number) => (Number(n) || 0).toLocaleString("en-GB", { maximumFractionDigits: 2 });
const marginPct = (profit: number, sales: number) => (sales ? (profit / sales) * 100 : 0);
const profitTone = (v: number) =>
  v < -0.004 ? "text-rose-600 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400";

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function ItemSalesMarginAnalysisReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [reportType, setReportType] = useState<ReportMode>("Summary");
  const [items, setItems] = useState<ItemLookupRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerLookupItem[]>([]);
  const [salespersons, setSalespersons] = useState<Employee[]>([]);
  const [showMore, setShowMore] = useState(true);

  const [itemModal, setItemModal] = useState(false);
  const [customerModal, setCustomerModal] = useState(false);
  const [salespersonModal, setSalespersonModal] = useState(false);

  // Results
  const [data, setData] = useState<MarginGroup[]>([]);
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
      query.append("startDate", format(fromDate, "yyyy-MM-dd"));
      query.append("endDate", format(toDate, "yyyy-MM-dd"));
      query.append("reportType", reportType);
      if (items.length) query.append("itemIds", items.map((i) => i.id).join(","));
      if (customers.length) query.append("customerIds", customers.map((c) => c.id).join(","));
      if (salespersons.length) query.append("salespersonIds", salespersons.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/fin-margin-anlys?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the sales margin analysis.");

      setData(Array.isArray(json.data) ? json.data : []);
      setGenerated({ mode: reportType, from: fromDate, to: toDate });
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
    setReportType("Summary");
    setItems([]);
    setCustomers([]);
    setSalespersons([]);
    setData([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const totals = useMemo(
    () =>
      data.reduce(
        (acc, g) => ({
          qty: acc.qty + (Number(g.total_qty) || 0),
          sales: acc.sales + (Number(g.total_sales_lcy) || 0),
          promotion: acc.promotion + (Number(g.total_promotion_lcy) || 0),
          cost: acc.cost + (Number(g.total_cost_lcy) || 0),
          before: acc.before + (Number(g.total_profit_before) || 0),
          after: acc.after + (Number(g.total_profit_after) || 0),
          standardLines: acc.standardLines + (Number(g.standard_cost_lines) || 0),
          loss: acc.loss + (Number(g.total_profit_after) < 0 ? 1 : 0),
        }),
        { qty: 0, sales: 0, promotion: 0, cost: 0, before: 0, after: 0, standardLines: 0, loss: 0 },
      ),
    [data],
  );

  const mode = generated?.mode ?? reportType;
  const detailed = mode === "Detailed";
  const hasData = data.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";

  const exportTo = (bookType: "xlsx" | "csv") => {
    const rows: Record<string, string | number>[] = [];
    if (detailed) {
      data.forEach((g) =>
        g.entries.forEach((e) =>
          rows.push({
            "Item No.": g.item_no,
            "Item Description": g.description,
            "Posting Date": fmtDate(e.posting_date),
            "Doc. Type": e.doc_type,
            "Doc. No.": e.doc_no,
            "Cust. Name": e.customer_name,
            Salesperson: e.salesperson,
            "Qty.": e.quantity,
            "U.O.M": e.uom,
            "Unit Price": e.unit_price,
            "Unit Cost": Math.round(e.unit_cost * 100) / 100,
            "Cost Basis": e.cost_source === "shipment" ? "Shipment cost" : "Standard cost",
            "Sales (LCY)": e.sales_lcy,
            "Promotion (LCY)": e.promotion_lcy,
            "Cost (LCY)": e.cost_lcy,
            "Profit Before Promotion (LCY)": e.profit_before,
            "Profit After Promotion (LCY)": e.profit_after,
          }),
        ),
      );
    } else {
      data.forEach((g) =>
        rows.push({
          "Item No.": g.item_no,
          "Item Name": g.description,
          Quantity: g.total_qty,
          "Sales (LCY)": g.total_sales_lcy,
          "Cost (LCY)": g.total_cost_lcy,
          "Profit Before Promotion (LCY)": g.total_profit_before,
          "Profit After Promotion (LCY)": g.total_profit_after,
          "Margin %": Math.round(marginPct(g.total_profit_after, g.total_sales_lcy) * 10) / 10,
        }),
      );
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Sales Margin");
    XLSX.writeFile(wb, `Item_Sales_Margin_${mode}_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  const names = (list: { name?: string; display_name?: string }[]) => list.map((x) => x.display_name || x.name || "").join("; ");

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Item(s) Sales Margin Analysis" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:chart-pie-2"
        title="Item(s) Sales Margin Analysis"
        subtitle="Profit per item on posted sales invoices, before and after promotions."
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
            <Field label="Customer(s)">
              <LookupField
                value={names(customers)}
                placeholder="All customers"
                count={customers.length}
                onOpen={() => setCustomerModal(true)}
                onClear={() => setCustomers([])}
              />
            </Field>
            <Field label="Salesperson(s)">
              <LookupField
                value={names(salespersons)}
                placeholder="All salespersons"
                count={salespersons.length}
                onOpen={() => setSalespersonModal(true)}
                onClear={() => setSalespersons([])}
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
        <Field label="Item(s)">
          <LookupField
            value={items.map((i) => [i.item_code, i.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All items"
            count={items.length}
            onOpen={() => setItemModal(true)}
            onClear={() => setItems([])}
          />
        </Field>
        <Field label="Report Type">
          <Segmented
            value={reportType}
            onChange={setReportType}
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
          <h1 className="text-xl font-bold">Item(s) Sales Margin Analysis – {mode}</h1>
          <p className="text-sm">
            {companyName} · From {fmtDate(generated.from)} to {fmtDate(generated.to)}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Sales (LCY)", value: fmtMoney(totals.sales), icon: "tabler:coins", tone: "emerald" },
            { label: "Cost (LCY)", value: fmtMoney(totals.cost), icon: "tabler:package", tone: "teal" },
            {
              label: "Profit After Promotion",
              value: fmtMoney(totals.after),
              icon: totals.after < 0 ? "tabler:trending-down" : "tabler:trending-up",
              tone: totals.after < 0 ? "rose" : "lime",
            },
            {
              label: "Margin",
              value: `${marginPct(totals.after, totals.sales).toFixed(1)}%`,
              icon: "tabler:percentage",
              tone: totals.loss ? "amber" : "teal",
            },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Working out sales margins..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No posted sales for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing was invoiced between ${periodText}. Try another period or fewer filters.`
              : "Summary lists profit per item, most profitable first. Detailed shows every invoice line per item."
          }
        />
      ) : (
        <div className="space-y-4">
          {!detailed ? (
            <GroupCard
              icon="tabler:list-numbers"
              title="Sales margin by item"
              subtitle={`From ${fmtDate(generated?.from)} to ${fmtDate(generated?.to)} · ${data.length} ${data.length === 1 ? "item" : "items"} · most profitable first${
                companyName ? ` · ${companyName}` : ""
              }`}
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>Item No.</th>
                      <th className={rkTh}>Item Name</th>
                      <th className={`${rkTh} text-right`}>Quantity</th>
                      <th className={`${rkTh} text-right`}>Sales (LCY)</th>
                      <th className={`${rkTh} text-right`}>Cost (LCY)</th>
                      <th className={`${rkTh} text-right`}>Profit Before Promotion (LCY)</th>
                      <th className={`${rkTh} ${rkHeadStrong} text-right`}>Profit After Promotion (LCY)</th>
                      <th className={`${rkTh} pr-5 text-right`}>Margin</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {data.map((g) => {
                      const m = marginPct(g.total_profit_after, g.total_sales_lcy);
                      return (
                        <tr key={g.item_id} className={rkRow}>
                          <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                            {g.item_no}
                          </td>
                          <td className="min-w-[200px] px-3 py-2 text-slate-900 dark:text-slate-100">
                            {g.description}
                            {g.standard_cost_lines > 0 && (
                              <span
                                title="Some lines have no shipment cost, so the item's standard cost was used."
                                className="ml-1.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                              >
                                Std cost
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtQty(g.total_qty)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(g.total_sales_lcy)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(g.total_cost_lcy)}</td>
                          <td className={`px-3 py-2 text-right font-semibold tabular-nums ${profitTone(g.total_profit_before)}`}>
                            {fmtMoney(g.total_profit_before)}
                          </td>
                          <td
                            className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${profitTone(g.total_profit_after)}`}
                          >
                            {fmtMoney(g.total_profit_after)}
                          </td>
                          <td className={`px-3 py-2 pr-5 text-right font-semibold tabular-nums ${profitTone(m)}`}>{m.toFixed(1)}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className={rkFootRow}>
                      <td colSpan={2} className="px-3 py-2.5 pl-5 text-right">
                        Total
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(totals.qty)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.sales)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.cost)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.before)}</td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(totals.after)}</td>
                      <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{marginPct(totals.after, totals.sales).toFixed(1)}%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </GroupCard>
          ) : (
            data.map((g) => {
              const isCollapsed = Boolean(collapsed[g.item_id]);
              return (
                <GroupCard
                  key={g.item_id}
                  icon="tabler:package"
                  title={
                    <>
                      <span className="font-mono text-emerald-800 dark:text-emerald-400">{g.item_no}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {g.description}
                    </>
                  }
                  subtitle={`From ${fmtDate(generated?.from)} to ${fmtDate(generated?.to)} · ${g.entries.length} ${
                    g.entries.length === 1 ? "line" : "lines"
                  }`}
                  chips={[
                    { text: `Qty ${fmtQty(g.total_qty)}`, tone: "teal" },
                    { text: `Margin ${marginPct(g.total_profit_after, g.total_sales_lcy).toFixed(1)}%`, tone: g.total_profit_after < 0 ? "rose" : "plain" },
                    { text: `Profit ${fmtMoney(g.total_profit_after)}`, tone: g.total_profit_after < 0 ? "rose" : "solid" },
                  ]}
                  collapsed={isCollapsed}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [g.item_id]: !prev[g.item_id] }))}
                >
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className={rkHeadRow}>
                          <th className={`${rkTh} pl-5`}>Posting Date</th>
                          <th className={rkTh}>Doc. Type</th>
                          <th className={rkTh}>Doc. No.</th>
                          <th className={rkTh}>Cust. Name</th>
                          <th className={rkTh}>Salesperson</th>
                          <th className={`${rkTh} text-right`}>Qty.</th>
                          <th className={rkTh}>U.O.M</th>
                          <th className={`${rkTh} text-right`}>Unit Price</th>
                          <th className={`${rkTh} text-right`}>Unit Cost</th>
                          <th className={`${rkTh} text-right`}>Profit Before Promotion (LCY)</th>
                          <th className={`${rkTh} ${rkHeadStrong} pr-5 text-right`}>Profit After Promotion (LCY)</th>
                        </tr>
                      </thead>
                      <tbody className={rkBody}>
                        {g.entries.map((e) => (
                          <tr key={e.id} className={rkRow}>
                            <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(e.posting_date)}</td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {e.doc_type}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{e.doc_no}</td>
                            <td className="min-w-[170px] px-3 py-2 text-slate-900 dark:text-slate-100">{e.customer_name}</td>
                            <td className="px-3 py-2">{e.salesperson}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmtQty(e.quantity)}</td>
                            <td className="px-3 py-2">{e.uom}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(e.unit_price)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                              {fmtMoney(e.unit_cost)}
                              {e.cost_source === "standard" && (
                                <span title="No shipment cost for this line: the item's standard cost was used." className="ml-1 text-[10px] font-bold text-amber-600">
                                  *
                                </span>
                              )}
                            </td>
                            <td className={`px-3 py-2 text-right font-semibold tabular-nums ${profitTone(e.profit_before)}`}>{fmtMoney(e.profit_before)}</td>
                            <td
                              className={`bg-emerald-100/40 px-3 py-2 pr-5 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${profitTone(e.profit_after)}`}
                            >
                              {fmtMoney(e.profit_after)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className={rkFootRow}>
                          <td colSpan={5} className="px-3 py-2.5 pl-5 text-right">
                            Item Total
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(g.total_qty)}</td>
                          <td colSpan={3} className="px-3 py-2.5" />
                          <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(g.total_profit_before)}</td>
                          <td className="bg-emerald-700 px-3 py-2.5 pr-5 text-right tabular-nums text-white">{fmtMoney(g.total_profit_after)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </GroupCard>
              );
            })
          )}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Sales (LCY)", value: fmtMoney(totals.sales) },
              { label: "Promotions (LCY)", value: fmtMoney(totals.promotion), tone: "text-amber-200" },
              { label: "Cost (LCY)", value: fmtMoney(totals.cost), tone: "text-amber-200" },
              { label: "Profit Before Promotion", value: fmtMoney(totals.before), tone: totals.before < 0 ? "text-rose-200" : "text-emerald-100" },
              { label: "Profit After Promotion", value: fmtMoney(totals.after), tone: totals.after < 0 ? "text-rose-200" : "text-emerald-100" },
              { label: "Margin", value: `${marginPct(totals.after, totals.sales).toFixed(1)}%` },
            ]}
            note={
              totals.standardLines > 0
                ? `Cost is the actual cost of the stock shipped; ${totals.standardLines} ${
                    totals.standardLines === 1 ? "line has" : "lines have"
                  } no shipment cost and use the item's standard cost (marked Std cost / *).`
                : "Cost is the actual cost of the stock shipped for each order line. Promotions are the line discounts."
            }
          />
        </div>
      )}

      {itemModal && (
        <ItemLookupModal
          open={itemModal}
          multiple={true}
          onClose={() => setItemModal(false)}
          onSelectMultiple={(list: ItemLookupRecord[]) => setItems(list)}
        />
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
