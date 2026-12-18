// app/[slug]/reports/pur_grni/page.tsx
//
// Goods Received Not Invoiced (GRNI): purchase orders whose stock was received (posted
// receipts) but which were not invoiced as at a date. One filter (As at Date); results open in
// a pop-up with PDF / Excel downloads, grouped by supplier, by purchase order or by receipt line.

"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { ReportResultsModal } from "@/app/components/reports/ReportResultsModal";
import { downloadTablePdf, type PdfRow } from "@/lib/reports/pdf-table";
import {
  ErrorBanner,
  Field,
  FilterCard,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
  fmtDate,
  rkCard,
  rkInput,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type GrniLine = {
  purchase_order_id: string;
  order_no: string;
  order_date: string | null;
  supplier_id: string | null;
  supplier_no: string;
  supplier_name: string;
  currency_code: string;
  receipt_no: string;
  receipt_date: string | null;
  item_code: string;
  item_name: string;
  warehouse_code: string;
  quantity: number;
  unit_cost: number;
  amount: number;
  amount_lcy: number;
  days: number;
};

type Order = {
  id: string;
  order_no: string;
  order_date: string | null;
  currency_code: string;
  first_receipt: string | null;
  last_receipt: string | null;
  receipts: number;
  quantity: number;
  amount: number;
  amount_lcy: number;
  /** Age of the oldest receipt still not invoiced. */
  days: number;
  lines: GrniLine[];
};

type Supplier = {
  key: string;
  supplier_no: string;
  supplier_name: string;
  orders: Order[];
  amount_lcy: number;
};

type View = "orders" | "lines";

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtNum = (n: number, digits = 2) =>
  n.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const fmtQty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

/** Age band colour for a receipt that is still not invoiced. */
const ageTone = (days: number) =>
  days > 90
    ? "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900"
    : days > 30
      ? "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900"
      : "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900";

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function GoodsReceivedNotInvoicedReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [asOfDate, setAsOfDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [baseCode, setBaseCode] = useState("GBP");

  const [rows, setRows] = useState<GrniLine[]>([]);
  const [generatedAsOf, setGeneratedAsOf] = useState<Date | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [view, setView] = useState<View>("orders");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => {
        const base = Array.isArray(list) ? (list as { code?: string; is_base?: boolean }[]).find((c) => c.is_base) : null;
        if (!cancelled && base?.code) setBaseCode(base.code.toUpperCase());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const money = useMemo(() => {
    let f: Intl.NumberFormat;
    try {
      f = new Intl.NumberFormat("en-GB", { style: "currency", currency: baseCode });
    } catch {
      f = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return (n: number) => f.format(n || 0);
  }, [baseCode]);

  const handleGenerateReport = async () => {
    if (!asOfDate) {
      setValidationError("Please choose the As at date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);
    try {
      setLoading(true);
      const res = await fetch("/api/reports/grni", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ asOf: format(asOfDate, "yyyy-MM-dd") }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");
      const list: GrniLine[] = Array.isArray(json.rows) ? json.rows : [];
      setRows(list);
      setGeneratedAsOf(asOfDate);
      setCollapsed({});
      setResultsOpen(list.length > 0);
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setAsOfDate(startOfDay(new Date()));
    setRows([]);
    setGeneratedAsOf(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  /* ---------------- Grouping: supplier → purchase order → receipt lines ---------------- */

  const suppliers = useMemo<Supplier[]>(() => {
    const bySupplier = new Map<string, Supplier>();
    for (const line of rows) {
      const key = line.supplier_id || line.supplier_name || "—";
      let s = bySupplier.get(key);
      if (!s) {
        s = { key, supplier_no: line.supplier_no, supplier_name: line.supplier_name || "Unknown supplier", orders: [], amount_lcy: 0 };
        bySupplier.set(key, s);
      }
      let o = s.orders.find((x) => x.id === line.purchase_order_id);
      if (!o) {
        o = {
          id: line.purchase_order_id,
          order_no: line.order_no,
          order_date: line.order_date,
          currency_code: line.currency_code,
          first_receipt: line.receipt_date,
          last_receipt: line.receipt_date,
          receipts: 0,
          quantity: 0,
          amount: 0,
          amount_lcy: 0,
          days: 0,
          lines: [],
        };
        s.orders.push(o);
      }
      o.lines.push(line);
      o.quantity += line.quantity;
      o.amount = round2(o.amount + line.amount);
      o.amount_lcy = round2(o.amount_lcy + line.amount_lcy);
      o.days = Math.max(o.days, line.days);
      if (line.receipt_date && (!o.first_receipt || line.receipt_date < o.first_receipt)) o.first_receipt = line.receipt_date;
      if (line.receipt_date && (!o.last_receipt || line.receipt_date > o.last_receipt)) o.last_receipt = line.receipt_date;
      s.amount_lcy = round2(s.amount_lcy + line.amount_lcy);
    }
    for (const s of bySupplier.values()) {
      for (const o of s.orders) o.receipts = new Set(o.lines.map((l) => l.receipt_no)).size;
    }
    return Array.from(bySupplier.values()).sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));
  }, [rows]);

  const totals = useMemo(() => {
    const orders = suppliers.flatMap((s) => s.orders);
    const total = round2(rows.reduce((sum, l) => sum + l.amount_lcy, 0));
    const over30 = round2(rows.filter((l) => l.days > 30).reduce((sum, l) => sum + l.amount_lcy, 0));
    const over90 = round2(rows.filter((l) => l.days > 90).reduce((sum, l) => sum + l.amount_lcy, 0));
    const oldest = orders.reduce((m, o) => Math.max(m, o.days), 0);
    const oldestOrder = orders.find((o) => o.days === oldest);
    const byCurrency = new Map<string, number>();
    rows.forEach((l) => byCurrency.set(l.currency_code, round2((byCurrency.get(l.currency_code) ?? 0) + l.amount)));
    return { total, over30, over90, oldest, oldestOrder, orderCount: orders.length, supplierCount: suppliers.length, byCurrency };
  }, [rows, suppliers]);

  const hasData = Boolean(generatedAsOf) && rows.length > 0;
  const asOfText = generatedAsOf ? format(generatedAsOf, "dd MMM yyyy") : "";
  const foreign = Array.from(totals.byCurrency.keys()).some((c) => c !== baseCode);
  const subtitleText = [companyName, `As at ${asOfText}`, view === "orders" ? "By purchase order" : "By receipt line", baseCode]
    .filter(Boolean)
    .join(" · ");
  const fileBase = `GRNI_${generatedAsOf ? format(generatedAsOf, "yyyyMMdd") : format(new Date(), "yyyyMMdd")}`;
  const pct = (v: number) => (totals.total ? `${((v / totals.total) * 100).toFixed(1)}%` : "0.0%");

  /* ---------------- Exports ---------------- */

  type ExportTable = { headers: string[]; widths: number[]; amountFrom: number; rows: { kind: PdfRow["kind"]; cells: (string | number | null)[] }[] };

  const exportTable = (): ExportTable => {
    const out: ExportTable["rows"] = [];
    if (view === "orders") {
      const headers = ["PO No.", "Order Date", "First Receipt", "Last Receipt", "Receipts", "Received Qty", "Age (Days)", "Currency", "Amount", `Amount (${baseCode})`];
      suppliers.forEach((s) => {
        out.push({ kind: "group", cells: [`${s.supplier_no ? `${s.supplier_no} · ` : ""}${s.supplier_name} · ${s.orders.length} ${s.orders.length === 1 ? "order" : "orders"}`] });
        s.orders.forEach((o) =>
          out.push({
            kind: "row",
            cells: [o.order_no, fmtDate(o.order_date), fmtDate(o.first_receipt), fmtDate(o.last_receipt), o.receipts, o.quantity, o.days, o.currency_code, o.amount, o.amount_lcy],
          }),
        );
        out.push({ kind: "subtotal", cells: ["Supplier Total", "", "", "", "", "", "", "", null, s.amount_lcy] });
      });
      out.push({ kind: "grand", cells: [`Total Not Invoiced (${baseCode})`, "", "", "", "", "", "", "", null, totals.total] });
      return { headers, widths: [1.1, 0.9, 0.9, 0.9, 0.7, 0.9, 0.7, 0.7, 1.1, 1.2], amountFrom: 8, rows: out };
    }
    const headers = ["PO No.", "Receipt No.", "Receipt Date", "Item", "Warehouse", "Qty", "Unit Cost", "Age (Days)", "Currency", "Amount", `Amount (${baseCode})`];
    suppliers.forEach((s) => {
      out.push({ kind: "group", cells: [`${s.supplier_no ? `${s.supplier_no} · ` : ""}${s.supplier_name}`] });
      s.orders.forEach((o) =>
        o.lines.forEach((l) =>
          out.push({
            kind: "row",
            cells: [
              o.order_no,
              l.receipt_no,
              fmtDate(l.receipt_date),
              [l.item_code, l.item_name].filter(Boolean).join(" · "),
              l.warehouse_code,
              l.quantity,
              l.unit_cost,
              l.days,
              l.currency_code,
              l.amount,
              l.amount_lcy,
            ],
          }),
        ),
      );
      out.push({ kind: "subtotal", cells: ["Supplier Total", "", "", "", "", "", "", "", "", null, s.amount_lcy] });
    });
    out.push({ kind: "grand", cells: [`Total Not Invoiced (${baseCode})`, "", "", "", "", "", "", "", "", null, totals.total] });
    return { headers, widths: [1, 1, 0.9, 2.4, 0.8, 0.6, 0.8, 0.6, 0.6, 1, 1.1], amountFrom: 9, rows: out };
  };

  const exportToExcel = () => {
    const t = exportTable();
    const aoa: (string | number | null)[][] = [
      ["Goods Received Not Invoiced"],
      [subtitleText],
      [],
      t.headers,
      ...t.rows.map((r) => (r.kind === "group" ? [r.cells[0]] : r.cells)),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    t.rows.forEach((r, i) => {
      if (r.kind === "group") return;
      for (let c = t.amountFrom; c < t.headers.length; c++) {
        const ref = XLSX.utils.encode_cell({ r: 4 + i, c });
        if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00";
      }
      if (view === "lines") {
        const ref = XLSX.utils.encode_cell({ r: 4 + i, c: 6 });
        if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00";
      }
    });
    ws["!cols"] = t.headers.map((h, i) => ({ wch: view === "lines" && i === 3 ? 40 : Math.max(12, h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "GRNI");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportToPdf = async () => {
    const t = exportTable();
    try {
      setPdfBusy(true);
      await downloadTablePdf(
        {
          title: "Goods Received Not Invoiced",
          subtitle: subtitleText,
          figures: [
            { label: "Total Not Invoiced", value: `${baseCode} ${fmtNum(totals.total)}` },
            { label: "Purchase Orders", value: `${totals.orderCount} (${totals.supplierCount} ${totals.supplierCount === 1 ? "supplier" : "suppliers"})` },
            { label: "Over 30 Days", value: `${baseCode} ${fmtNum(totals.over30)}` },
            { label: "Oldest Receipt", value: `${totals.oldest} days` },
          ],
          columns: t.headers.map((h, i) => ({
            header: h,
            width: t.widths[i],
            align: typeof t.rows.find((r) => r.kind === "row")?.cells[i] === "number" ? "right" : "left",
          })),
          rows: t.rows.map((r) => ({
            kind: r.kind,
            cells: r.cells.map((c, i) =>
              c === null
                ? ""
                : typeof c === "number"
                  ? i >= t.amountFrom || (view === "lines" && i === 6)
                    ? fmtNum(c)
                    : fmtQty(c)
                  : c,
            ),
          })),
          note: `Stock received on posted purchase receipts up to ${asOfText} whose purchase order was not invoiced by that date. ${baseCode} values use each receipt's exchange rate.`,
        },
        fileBase,
      );
    } catch (err) {
      console.error(err);
      setLoadError("The PDF could not be created. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };

  /* ---------------- KPI cards ---------------- */

  const kpiCards = [
    {
      label: "Total Not Invoiced",
      value: money(totals.total),
      icon: "tabler:package-import",
      aside: { text: `${rows.length} ${rows.length === 1 ? "line" : "lines"}`, hint: "received" },
    },
    {
      label: "Purchase Orders",
      value: totals.orderCount.toLocaleString("en-GB"),
      icon: "tabler:file-invoice",
      aside: { text: `${totals.supplierCount} ${totals.supplierCount === 1 ? "supplier" : "suppliers"}` },
    },
    {
      label: "Over 30 Days",
      value: money(totals.over30),
      icon: "tabler:clock-exclamation",
      aside: { text: pct(totals.over30), hint: "of total", tone: totals.over30 > 0 ? ("warn" as const) : ("good" as const) },
    },
    {
      label: "Oldest Receipt",
      value: `${totals.oldest} ${totals.oldest === 1 ? "day" : "days"}`,
      icon: "tabler:hourglass",
      aside: totals.oldestOrder
        ? { text: totals.oldestOrder.order_no, hint: "purchase order", tone: totals.oldest > 90 ? ("bad" as const) : ("neutral" as const) }
        : undefined,
    },
  ];

  /* ---------------- On-screen table ---------------- */

  const amt = "whitespace-nowrap px-3 text-right tabular-nums";
  const colCount = view === "orders" ? 10 : 11;
  const orderHref = (id: string) => `/${slug}/purchases/purchase-orders/${id}`;

  const ageBadge = (days: number) => (
    <span className={`inline-flex min-w-[44px] justify-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${ageTone(days)}`}>{days}</span>
  );

  const head =
    view === "orders" ? (
      <tr className="text-[12px] text-slate-900 dark:text-white">
        <th className="rounded-l-lg bg-slate-50 px-3 py-3 pl-4 font-bold dark:bg-slate-900/60">PO No.</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Order Date</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">First Receipt</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Last Receipt</th>
        <th className="bg-slate-50 px-3 py-3 text-center font-bold dark:bg-slate-900/60">Receipts</th>
        <th className="bg-slate-50 px-3 py-3 text-right font-bold dark:bg-slate-900/60">Received Qty</th>
        <th className="bg-slate-50 px-3 py-3 text-center font-bold dark:bg-slate-900/60">Age (Days)</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Currency</th>
        <th className="bg-slate-50 px-3 py-3 text-right font-bold dark:bg-slate-900/60">Amount</th>
        <th className="rounded-r-lg bg-slate-50 px-3 py-3 pr-4 text-right font-bold dark:bg-slate-900/60">Amount ({baseCode})</th>
      </tr>
    ) : (
      <tr className="text-[12px] text-slate-900 dark:text-white">
        <th className="rounded-l-lg bg-slate-50 px-3 py-3 pl-4 font-bold dark:bg-slate-900/60">PO No.</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Receipt No.</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Receipt Date</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Item</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Warehouse</th>
        <th className="bg-slate-50 px-3 py-3 text-right font-bold dark:bg-slate-900/60">Qty</th>
        <th className="bg-slate-50 px-3 py-3 text-right font-bold dark:bg-slate-900/60">Unit Cost</th>
        <th className="bg-slate-50 px-3 py-3 text-center font-bold dark:bg-slate-900/60">Age (Days)</th>
        <th className="bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60">Currency</th>
        <th className="bg-slate-50 px-3 py-3 text-right font-bold dark:bg-slate-900/60">Amount</th>
        <th className="rounded-r-lg bg-slate-50 px-3 py-3 pr-4 text-right font-bold dark:bg-slate-900/60">Amount ({baseCode})</th>
      </tr>
    );

  const cell = "border-b border-slate-100 py-2 dark:border-slate-800";
  const poLink = (o: Order) => (
    <a
      href={orderHref(o.id)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
      title="Open the purchase order"
    >
      {o.order_no || "—"}
      <Icon icon="tabler:external-link" className="h-3.5 w-3.5" />
    </a>
  );

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Goods Received Not Invoiced" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:package-import"
        title="Goods Received Not Invoiced"
        subtitle="Purchase orders whose stock has been received but not yet invoiced."
        canExport={hasData}
        onExcel={exportToExcel}
      />

      <FilterCard
        showMore={false}
        onToggleMore={() => {}}
        validationError={validationError}
        loading={loading}
        onClear={handleClearFilters}
        onGenerate={() => void handleGenerateReport()}
      >
        <Field label="Date As at" required>
          <DatePicker
            value={asOfDate}
            onChange={(d) => {
              setAsOfDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {loading ? (
        <ReportLoading text="Finding received goods not yet invoiced..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generatedAsOf ? "No goods received and not invoiced at this date." : "Choose the As at date and generate the report."}
          hint={
            generatedAsOf
              ? `Every purchase order received by ${asOfText} had been invoiced by then.`
              : "Shows stock received on posted purchase receipts whose purchase order was not invoiced by that date. Results open in a pop-up, with PDF and Excel downloads."
          }
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon="tabler:report-analytics" className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Goods Received Not Invoiced is ready</p>
              <p className="text-xs text-slate-500">
                As at {asOfText} · {totals.orderCount} {totals.orderCount === 1 ? "purchase order" : "purchase orders"} · {money(totals.total)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResultsOpen(true)}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:eye" className="h-5 w-5" />
            View Results
          </button>
        </section>
      )}

      <ReportResultsModal
        open={resultsOpen && hasData}
        icon="tabler:package-import"
        title="Goods Received Not Invoiced"
        subtitle={subtitleText}
        onClose={() => setResultsOpen(false)}
        onPdf={() => void exportToPdf()}
        onExcel={exportToExcel}
        pdfBusy={pdfBusy}
        toolbar={
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Show</p>
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: "orders", label: "By Purchase Order" },
                  { value: "lines", label: "By Receipt Line" },
                ]}
              />
            </div>
            <div className="ml-auto flex items-center gap-2 self-end">
              <button
                type="button"
                onClick={() => setCollapsed({})}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <Icon icon="tabler:arrows-maximize" className="h-3.5 w-3.5" />
                Expand all
              </button>
              <button
                type="button"
                onClick={() => setCollapsed(Object.fromEntries(suppliers.map((s) => [s.key, true])))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <Icon icon="tabler:arrows-minimize" className="h-3.5 w-3.5" />
                Collapse all
              </button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpiCards.map((card, index) => (
            <KpiCard
              key={card.label}
              tone={KPI_TONE_ORDER[index % KPI_TONE_ORDER.length]}
              icon={card.icon}
              label={card.label}
              value={card.value}
              aside={card.aside}
            />
          ))}
        </div>

        <section className={`${rkCard} overflow-hidden`}>
          <div className="overflow-x-auto p-2">
            <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-left text-[13px]">
              <thead>{head}</thead>
              <tbody className="text-slate-800 dark:text-slate-200">
                {suppliers.map((s) => {
                  const isOpen = !collapsed[s.key];
                  return (
                    <Fragment key={s.key}>
                      <tr>
                        <td colSpan={colCount} className="h-2" />
                      </tr>
                      <tr className="bg-emerald-50 text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                        <td colSpan={colCount - 1} className="rounded-l-lg px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setCollapsed((p) => ({ ...p, [s.key]: !p[s.key] }))}
                            aria-expanded={isOpen}
                            className="inline-flex items-center gap-2 text-[14px] font-bold"
                          >
                            <Icon icon="tabler:chevron-down" className={`h-4 w-4 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                            {s.supplier_no && <span className="font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{s.supplier_no}</span>}
                            {s.supplier_name}
                            <span className="text-xs font-medium text-slate-500">
                              {s.orders.length} {s.orders.length === 1 ? "order" : "orders"}
                            </span>
                          </button>
                        </td>
                        <td className={`${amt} rounded-r-lg py-2.5 pr-4 text-[14px] font-bold`}>{money(s.amount_lcy)}</td>
                      </tr>

                      {isOpen &&
                        (view === "orders"
                          ? s.orders.map((o) => (
                              <tr key={o.id} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                                <td className={`${cell} px-3 pl-9`}>{poLink(o)}</td>
                                <td className={`${cell} px-3`}>{fmtDate(o.order_date)}</td>
                                <td className={`${cell} px-3`}>{fmtDate(o.first_receipt)}</td>
                                <td className={`${cell} px-3`}>{fmtDate(o.last_receipt)}</td>
                                <td className={`${cell} px-3 text-center tabular-nums`}>{o.receipts}</td>
                                <td className={`${cell} ${amt}`}>{fmtQty(o.quantity)}</td>
                                <td className={`${cell} px-3 text-center`}>{ageBadge(o.days)}</td>
                                <td className={`${cell} px-3`}>{o.currency_code}</td>
                                <td className={`${cell} ${amt}`}>{fmtNum(o.amount)}</td>
                                <td className={`${cell} ${amt} pr-4 font-semibold`}>{money(o.amount_lcy)}</td>
                              </tr>
                            ))
                          : s.orders.flatMap((o) =>
                              o.lines.map((l, i) => (
                                <tr key={`${o.id}-${l.receipt_no}-${i}`} className="transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                                  <td className={`${cell} px-3 pl-9`}>{i === 0 ? poLink(o) : <span className="text-slate-300 dark:text-slate-600">″</span>}</td>
                                  <td className={`${cell} px-3 font-medium`}>{l.receipt_no || "—"}</td>
                                  <td className={`${cell} px-3`}>{fmtDate(l.receipt_date)}</td>
                                  <td className={`${cell} min-w-[220px] px-3`}>
                                    <span className="font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{l.item_code}</span>
                                    {l.item_name && <span className="ml-2">{l.item_name}</span>}
                                  </td>
                                  <td className={`${cell} px-3`}>{l.warehouse_code || "—"}</td>
                                  <td className={`${cell} ${amt}`}>{fmtQty(l.quantity)}</td>
                                  <td className={`${cell} ${amt}`}>{fmtNum(l.unit_cost)}</td>
                                  <td className={`${cell} px-3 text-center`}>{ageBadge(l.days)}</td>
                                  <td className={`${cell} px-3`}>{l.currency_code}</td>
                                  <td className={`${cell} ${amt}`}>{fmtNum(l.amount)}</td>
                                  <td className={`${cell} ${amt} pr-4 font-semibold`}>{money(l.amount_lcy)}</td>
                                </tr>
                              )),
                            ))}
                    </Fragment>
                  );
                })}

                <tr>
                  <td colSpan={colCount} className="h-3" />
                </tr>
                {foreign &&
                  Array.from(totals.byCurrency.entries())
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([code, value]) => (
                      <tr key={code} className="text-[13px] font-semibold text-slate-700 dark:text-slate-300">
                        <td colSpan={colCount - 2} className="px-3 py-1.5 pl-9 text-right">
                          Total in {code}
                        </td>
                        <td className={`${amt} py-1.5`}>{fmtNum(value)}</td>
                        <td />
                      </tr>
                    ))}
                <tr className="bg-emerald-900 text-[15px] font-bold text-white">
                  <td colSpan={colCount - 1} className="rounded-l-lg px-3 py-3.5 pl-9">
                    Total Not Invoiced ({baseCode})
                  </td>
                  <td className={`${amt} rounded-r-lg py-3.5 pr-4`}>{money(totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800">
            <span>
              Stock received on posted purchase receipts up to {asOfText} whose purchase order was not invoiced by then. {baseCode} values use each
              receipt&apos;s exchange rate.
            </span>
            <span className="inline-flex items-center gap-2">
              Age: {ageBadge(30)} up to 30 days {ageBadge(60)} 31–90 {ageBadge(91)} over 90
            </span>
          </p>
        </section>
      </ReportResultsModal>
    </div>
  );
}
