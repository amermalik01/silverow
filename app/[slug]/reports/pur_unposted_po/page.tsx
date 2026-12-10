// app/[slug]/reports/pur_unposted_po/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import SupplierLookupModal, {
  SupplierLookupItem,
} from "@/app/components/shared/modals/SupplierLookupModal";
import SalespersonLookupModal, {
  Employee,
} from "@/app/components/shared/modals/SalespersonLookupModal";
import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";
import GLAccountLookupModal, {
  GLAccountLookupRecord,
} from "@/app/components/shared/modals/GLAccountLookupModal";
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
  fmtQty,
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

type POLine = {
  id: string;
  item_code: string;
  description: string;
  quantity: number;
  unit_cost: number;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
};

type UnpostedPOHeader = {
  id: string;
  order_date: string;
  posting_date: string;
  po_no: string;
  supplier_no: string;
  supplier_name: string;
  req_receipt_date: string | null;
  receipt_date: string | null;
  shipping_city: string;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
  lines?: POLine[];
};

type ReportMeta = {
  title: string;
  start_date: string;
  end_date: string;
  report_type: string;
  view_mode: "summary" | "detailed";
  total_orders: number;
  total_amount_lcy: number;
  total_amount_incl_vat_lcy: number;
};

type ViewMode = "summary" | "detailed";
type DateBasis = "By Order Date" | "By Posting Date";

type Generated = { mode: ViewMode; basis: DateBasis; from: Date; to: Date };

const employeeLabel = (e: Employee) => [e.employee_code, e.display_name].filter(Boolean).join(" - ");

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function UnpostedPurchaseOrdersReport() {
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
  const [viewMode, setViewMode] = useState<ViewMode>("summary");
  const [showMore, setShowMore] = useState(true);

  const [selectedPurchasers, setSelectedPurchasers] = useState<Employee[]>([]);
  const [selectedSuppliers, setSelectedSuppliers] = useState<SupplierLookupItem[]>([]);
  const [selectedItems, setSelectedItems] = useState<ItemLookupRecord[]>([]);
  const [selectedGlAccounts, setSelectedGlAccounts] = useState<GLAccountLookupRecord[]>([]);

  const [purchaserModalOpen, setPurchaserModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [glModalOpen, setGlModalOpen] = useState(false);

  // Results
  const [meta, setMeta] = useState<ReportMeta | null>(null);
  const [orders, setOrders] = useState<UnpostedPOHeader[]>([]);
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
      const query = new URLSearchParams({
        startDate: format(fromDate, "yyyy-MM-dd"),
        endDate: format(toDate, "yyyy-MM-dd"),
        reportType,
        viewMode,
      });
      if (selectedPurchasers.length) query.append("purchaserIds", selectedPurchasers.map((p) => p.id).join(","));
      if (selectedSuppliers.length) query.append("supplierIds", selectedSuppliers.map((s) => s.id).join(","));
      if (selectedItems.length) query.append("itemIds", selectedItems.map((i) => i.id).join(","));
      if (selectedGlAccounts.length) query.append("glAccountIds", selectedGlAccounts.map((g) => g.id).join(","));

      const res = await fetch(`/api/reports/unposted-purchase-orders?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the unposted purchase orders report.");

      setMeta(json.data?.report_meta ?? null);
      setOrders(json.data?.orders || []);
      setGenerated({ mode: viewMode, basis: reportType, from: fromDate, to: toDate });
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
    setViewMode("summary");
    setSelectedPurchasers([]);
    setSelectedSuppliers([]);
    setSelectedItems([]);
    setSelectedGlAccounts([]);
    setMeta(null);
    setOrders([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const mode = generated?.mode ?? viewMode;
  const detailed = mode === "detailed";
  const hasData = orders.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const basisText = generated?.basis === "By Posting Date" ? "posting date" : "order date";

  const totals = useMemo(() => {
    const excl = meta?.total_amount_lcy ?? orders.reduce((s, o) => s + Number(o.amount_lcy || 0), 0);
    const incl = meta?.total_amount_incl_vat_lcy ?? orders.reduce((s, o) => s + Number(o.amount_incl_vat_lcy || 0), 0);
    const today = startOfDay(new Date());
    const late = orders.filter((o) => !o.receipt_date && o.req_receipt_date && new Date(o.req_receipt_date) < today).length;
    return {
      orders: meta?.total_orders ?? orders.length,
      suppliers: new Set(orders.map((o) => o.supplier_no || o.supplier_name)).size,
      excl,
      incl,
      vat: incl - excl,
      late,
    };
  }, [orders, meta]);

  const rowsForExport = () =>
    detailed
      ? orders.flatMap((o) =>
          (o.lines?.length ? o.lines : [null]).map((l) => ({
            "PO No": o.po_no,
            "Order Date": fmtDate(o.order_date),
            "Posting Date": fmtDate(o.posting_date),
            "Supplier No": o.supplier_no,
            "Supplier Name": o.supplier_name,
            "Item / Account": l?.item_code ?? "",
            Description: l?.description ?? "",
            Quantity: l?.quantity ?? "",
            "Unit Cost": l?.unit_cost ?? "",
            "Amount (LCY)": l?.amount_lcy ?? o.amount_lcy,
            "Amount Incl VAT (LCY)": l?.amount_incl_vat_lcy ?? o.amount_incl_vat_lcy,
          })),
        )
      : orders.map((o) => ({
          "Order Date": fmtDate(o.order_date),
          "Posting Date": fmtDate(o.posting_date),
          "PO No": o.po_no,
          "Supplier No": o.supplier_no,
          "Supplier Name": o.supplier_name,
          "Req Receipt Date": fmtDate(o.req_receipt_date),
          "Receipt Date": fmtDate(o.receipt_date),
          "Amount (LCY)": o.amount_lcy,
          "Amount Incl VAT (LCY)": o.amount_incl_vat_lcy,
          "Shipping City": o.shipping_city,
        }));

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rowsForExport()), "Unposted POs");
    XLSX.writeFile(workbook, `Unposted_POs_${format(new Date(), "yyyyMMdd")}.xlsx`);
  };

  const exportToCsv = () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rowsForExport()), "Unposted POs");
    XLSX.writeFile(workbook, `Unposted_POs_${format(new Date(), "yyyyMMdd")}.csv`, { bookType: "csv" });
  };

  const today = startOfDay(new Date());

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Unposted Purchase Orders" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:file-time"
        title="Unposted Purchase Orders"
        subtitle="Purchase orders not yet invoiced and posted, with their open value."
        canExport={hasData}
        onExcel={exportToExcel}
        onCsv={exportToCsv}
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
            <Field label="Supplier(s)">
              <LookupField
                value={selectedSuppliers.map((s) => s.name).join("; ")}
                placeholder="All suppliers"
                count={selectedSuppliers.length}
                onOpen={() => setSupplierModalOpen(true)}
                onClear={() => setSelectedSuppliers([])}
              />
            </Field>
            <Field label="Purchaser(s)">
              <LookupField
                value={selectedPurchasers.map(employeeLabel).join("; ")}
                placeholder="All purchasers"
                count={selectedPurchasers.length}
                onOpen={() => setPurchaserModalOpen(true)}
                onClear={() => setSelectedPurchasers([])}
              />
            </Field>
            <Field label="Item(s)">
              <LookupField
                value={selectedItems.map((i) => i.item_code).join("; ")}
                placeholder="All items"
                count={selectedItems.length}
                onOpen={() => setItemModalOpen(true)}
                onClear={() => setSelectedItems([])}
              />
            </Field>
            <Field label="G/L Account(s)">
              <LookupField
                value={selectedGlAccounts.map((g) => `${g.code} - ${g.name}`).join("; ")}
                placeholder="All G/L accounts"
                count={selectedGlAccounts.length}
                onOpen={() => setGlModalOpen(true)}
                onClear={() => setSelectedGlAccounts([])}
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
              { value: "By Order Date", label: "Order Date" },
              { value: "By Posting Date", label: "Posting Date" },
            ]}
          />
        </Field>
        <Field label="Report Type">
          <Segmented
            value={viewMode}
            onChange={setViewMode}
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
          <h1 className="text-xl font-bold">Unposted Purchase Orders – {detailed ? "Detailed" : "Summary"}</h1>
          <p className="text-sm">
            {companyName} · {periodText} (by {basisText})
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Open Orders", value: totals.orders.toLocaleString("en-GB"), icon: "tabler:file-time", tone: "emerald" },
            { label: "Suppliers", value: totals.suppliers.toLocaleString("en-GB"), icon: "tabler:building-store", tone: "teal" },
            { label: "Amount (LCY)", value: fmtMoney(totals.excl), icon: "tabler:coins", tone: "lime" },
            {
              label: totals.late ? "Late for receipt" : "Amount Incl. VAT",
              value: totals.late ? `${totals.late} ${totals.late === 1 ? "order" : "orders"}` : fmtMoney(totals.incl),
              icon: totals.late ? "tabler:truck-off" : "tabler:receipt-tax",
              tone: totals.late ? "rose" : "amber",
            },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating unposted purchase orders..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No unposted purchase orders for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing open between ${periodText}. Try another period or fewer filters.`
              : "Summary lists each order; Detailed shows the lines of every order."
          }
        />
      ) : (
        <div className="space-y-4">
          {!detailed ? (
            <GroupCard
              icon="tabler:file-time"
              title="Unposted purchase orders"
              subtitle={`${periodText} · by ${basisText} · ${orders.length} ${orders.length === 1 ? "order" : "orders"}${
                companyName ? ` · ${companyName}` : ""
              }`}
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className={rkHeadRow}>
                    <th className={`${rkTh} pl-5`}>PO No.</th>
                    <th className={rkTh}>Order Date</th>
                    <th className={rkTh}>Posting Date</th>
                    <th className={rkTh}>Supplier</th>
                    <th className={rkTh}>Req. Receipt</th>
                    <th className={rkTh}>Received</th>
                    <th className={rkTh}>City</th>
                    <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount (LCY)</th>
                    <th className={`${rkTh} pr-5 text-right`}>Incl. VAT (LCY)</th>
                  </tr>
                </thead>
                <tbody className={rkBody}>
                  {orders.map((po) => {
                    const late = !po.receipt_date && po.req_receipt_date && new Date(po.req_receipt_date) < today;
                    return (
                      <tr key={po.id} className={rkRow}>
                        <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                          {po.po_no}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">{fmtDate(po.order_date)}</td>
                        <td className="whitespace-nowrap px-3 py-2">{fmtDate(po.posting_date)}</td>
                        <td className="min-w-[180px] px-3 py-2">
                          <span className="block text-slate-900 dark:text-slate-100">{po.supplier_name}</span>
                          <span className="block font-mono text-[10px] text-slate-400">{po.supplier_no}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {fmtDate(po.req_receipt_date)}
                          {late && (
                            <span className="ml-1.5 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                              Late
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {po.receipt_date ? (
                            fmtDate(po.receipt_date)
                          ) : (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800">
                              Not yet
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">{po.shipping_city || "—"}</td>
                        <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                          {fmtMoney(po.amount_lcy)}
                        </td>
                        <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{fmtMoney(po.amount_incl_vat_lcy)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className={rkFootRow}>
                    <td colSpan={7} className="px-3 py-2.5 pl-5 text-right">
                      Total
                    </td>
                    <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(totals.excl)}</td>
                    <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(totals.incl)}</td>
                  </tr>
                </tfoot>
              </table>
            </GroupCard>
          ) : (
            orders.map((po) => {
              const isCollapsed = Boolean(collapsed[po.id]);
              const lines = po.lines ?? [];
              return (
                <GroupCard
                  key={po.id}
                  icon="tabler:file-invoice"
                  title={
                    <>
                      <span className="font-mono text-emerald-800 dark:text-emerald-400">{po.po_no}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {po.supplier_name}
                    </>
                  }
                  subtitle={`Ordered ${fmtDate(po.order_date)} · Req. receipt ${fmtDate(po.req_receipt_date)}${
                    po.shipping_city ? ` · ${po.shipping_city}` : ""
                  }`}
                  chips={[
                    { text: `${lines.length} ${lines.length === 1 ? "line" : "lines"}`, tone: "teal" },
                    { text: `Incl. VAT ${fmtMoney(po.amount_incl_vat_lcy)}`, tone: "amber" },
                    { text: `Amount ${fmtMoney(po.amount_lcy)}`, tone: "solid" },
                  ]}
                  collapsed={isCollapsed}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [po.id]: !prev[po.id] }))}
                >
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className={rkHeadRow}>
                        <th className={`${rkTh} pl-5`}>Item / Account</th>
                        <th className={rkTh}>Description</th>
                        <th className={`${rkTh} text-right`}>Quantity</th>
                        <th className={`${rkTh} text-right`}>Unit Cost</th>
                        <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount (LCY)</th>
                        <th className={`${rkTh} pr-5 text-right`}>Incl. VAT (LCY)</th>
                      </tr>
                    </thead>
                    <tbody className={rkBody}>
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-4 text-center text-slate-400">
                            No lines on this order.
                          </td>
                        </tr>
                      ) : (
                        lines.map((l) => (
                          <tr key={l.id} className={rkRow}>
                            <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                              {l.item_code || "—"}
                            </td>
                            <td className="min-w-[200px] px-3 py-2 text-slate-900 dark:text-slate-100">{l.description}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmtQty(l.quantity)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(l.unit_cost)}</td>
                            <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                              {fmtMoney(l.amount_lcy)}
                            </td>
                            <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{fmtMoney(l.amount_incl_vat_lcy)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      <tr className={rkFootRow}>
                        <td colSpan={4} className="px-3 py-2.5 pl-5 text-right">
                          Order Total
                        </td>
                        <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(po.amount_lcy)}</td>
                        <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(po.amount_incl_vat_lcy)}</td>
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
              { label: "Open Orders", value: totals.orders.toLocaleString("en-GB") },
              { label: "VAT (LCY)", value: fmtMoney(totals.vat), tone: "text-amber-200" },
              { label: "Amount Incl. VAT (LCY)", value: fmtMoney(totals.incl), tone: "text-emerald-100" },
              { label: "Amount Excl. VAT (LCY)", value: fmtMoney(totals.excl) },
            ]}
          />
        </div>
      )}

      {supplierModalOpen && (
        <SupplierLookupModal
          open={supplierModalOpen}
          multiple={true}
          onClose={() => setSupplierModalOpen(false)}
          onSelectMultiple={(suppliers: SupplierLookupItem[]) => setSelectedSuppliers(suppliers)}
        />
      )}
      {purchaserModalOpen && (
        <SalespersonLookupModal
          open={purchaserModalOpen}
          multiple={true}
          onClose={() => setPurchaserModalOpen(false)}
          onSelectMultiple={(purchasers: Employee[]) => setSelectedPurchasers(purchasers)}
        />
      )}
      {itemModalOpen && (
        <ItemLookupModal
          open={itemModalOpen}
          multiple={true}
          onClose={() => setItemModalOpen(false)}
          onSelectMultiple={(items: ItemLookupRecord[]) => setSelectedItems(items)}
        />
      )}
      {glModalOpen && (
        <GLAccountLookupModal
          open={glModalOpen}
          multiple={true}
          onClose={() => setGlModalOpen(false)}
          onSelectMultiple={(accounts: GLAccountLookupRecord[]) => setSelectedGlAccounts(accounts)}
        />
      )}
    </div>
  );
}
