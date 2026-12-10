// app/[slug]/reports/pur_posted_inv/page.tsx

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

type DocumentLine = {
  id: string;
  code: string;
  description: string;
  quantity: number;
  unit_cost: number;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
};

type PostedDocHeader = {
  id: string;
  doc_type: "Invoice" | "Debit Note";
  doc_date: string;
  doc_no: string;
  order_no: string;
  supplier_no: string;
  supplier_name: string;
  supp_doc_no: string;
  city: string;
  currency_code: string;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
  lines?: DocumentLine[];
};

type ReportMeta = {
  title: string;
  start_date: string;
  end_date: string;
  doc_type: string;
  view_mode: "summary" | "detailed";
  total_records: number;
  total_amount_lcy: number;
  total_amount_incl_vat_lcy: number;
};

type ViewMode = "summary" | "detailed";
type DocType = "Both" | "Invoices" | "Debit Notes";

type Generated = { mode: ViewMode; docType: DocType; from: Date; to: Date };

const employeeLabel = (e: Employee) => [e.employee_code, e.display_name].filter(Boolean).join(" - ");

function TypeChip({ type }: { type: PostedDocHeader["doc_type"] }) {
  return type === "Debit Note" ? (
    <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
      Debit Note
    </span>
  ) : (
    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
      Invoice
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function PostedInvoicesAndDebitNotesReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [docType, setDocType] = useState<DocType>("Both");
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
  const [documents, setDocuments] = useState<PostedDocHeader[]>([]);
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
        docType,
        viewMode,
      });
      if (selectedPurchasers.length) query.append("purchaserIds", selectedPurchasers.map((p) => p.id).join(","));
      if (selectedSuppliers.length) query.append("supplierIds", selectedSuppliers.map((s) => s.id).join(","));
      if (selectedItems.length) query.append("itemIds", selectedItems.map((i) => i.id).join(","));
      if (selectedGlAccounts.length) query.append("glAccountIds", selectedGlAccounts.map((g) => g.id).join(","));

      const res = await fetch(`/api/reports/posted-purchase-invoices-debit-notes?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the posted invoices report.");

      setMeta(json.data?.report_meta ?? null);
      setDocuments(json.data?.documents || []);
      setGenerated({ mode: viewMode, docType, from: fromDate, to: toDate });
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
    setDocType("Both");
    setViewMode("summary");
    setSelectedPurchasers([]);
    setSelectedSuppliers([]);
    setSelectedItems([]);
    setSelectedGlAccounts([]);
    setMeta(null);
    setDocuments([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const mode = generated?.mode ?? viewMode;
  const detailed = mode === "detailed";
  const hasData = documents.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";

  const totals = useMemo(() => {
    const t = documents.reduce(
      (acc, d) => {
        const excl = Number(d.amount_lcy || 0);
        const incl = Number(d.amount_incl_vat_lcy || 0);
        if (d.doc_type === "Debit Note") {
          acc.dnCount += 1;
          acc.dnExcl += excl;
        } else {
          acc.invCount += 1;
          acc.invExcl += excl;
        }
        acc.excl += excl;
        acc.incl += incl;
        return acc;
      },
      { invCount: 0, dnCount: 0, invExcl: 0, dnExcl: 0, excl: 0, incl: 0 },
    );
    return {
      ...t,
      excl: meta?.total_amount_lcy ?? t.excl,
      incl: meta?.total_amount_incl_vat_lcy ?? t.incl,
      suppliers: new Set(documents.map((d) => d.supplier_no || d.supplier_name)).size,
    };
  }, [documents, meta]);

  const rowsForExport = () =>
    detailed
      ? documents.flatMap((d) =>
          (d.lines?.length ? d.lines : [null]).map((l) => ({
            Type: d.doc_type,
            "Document Date": fmtDate(d.doc_date),
            "Document No": d.doc_no,
            "Supplier No": d.supplier_no,
            "Supplier Name": d.supplier_name,
            "Item / Account": l?.code ?? "",
            Description: l?.description ?? "",
            Quantity: l?.quantity ?? "",
            "Unit Cost": l?.unit_cost ?? "",
            "Amount (LCY)": l?.amount_lcy ?? d.amount_lcy,
            "Amount Incl VAT (LCY)": l?.amount_incl_vat_lcy ?? d.amount_incl_vat_lcy,
          })),
        )
      : documents.map((d) => ({
          Type: d.doc_type,
          "Document Date": fmtDate(d.doc_date),
          "Document No": d.doc_no,
          "Order No": d.order_no || "",
          "Supplier No": d.supplier_no,
          "Supplier Name": d.supplier_name,
          "Supp. Doc No": d.supp_doc_no || "",
          City: d.city || "",
          Currency: d.currency_code,
          "Amount (LCY)": d.amount_lcy,
          "Amount Incl VAT (LCY)": d.amount_incl_vat_lcy,
        }));

  const exportTo = (bookType: "xlsx" | "csv") => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rowsForExport()), "Posted Invoices & DNs");
    XLSX.writeFile(workbook, `Posted_Invoices_DNs_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Posted Purchase Invoices and Debit Notes" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:file-invoice"
        title="Posted Purchase Invoices & Debit Notes"
        subtitle="Posted supplier invoices and debit notes over a period, net of debit notes."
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
        <Field label="Documents">
          <Segmented
            value={docType}
            onChange={setDocType}
            options={[
              { value: "Both", label: "Both" },
              { value: "Invoices", label: "Invoices" },
              { value: "Debit Notes", label: "Debit Notes" },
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
          <h1 className="text-xl font-bold">Posted Purchase Invoices &amp; Debit Notes – {detailed ? "Detailed" : "Summary"}</h1>
          <p className="text-sm">
            {companyName} · {periodText} · {generated.docType}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            {
              label: "Invoices",
              value: `${totals.invCount} · ${fmtMoney(totals.invExcl)}`,
              icon: "tabler:file-invoice",
              tone: "emerald",
            },
            {
              label: "Debit Notes",
              value: `${totals.dnCount} · ${fmtMoney(totals.dnExcl)}`,
              icon: "tabler:receipt-refund",
              tone: "rose",
            },
            { label: "Net Amount (LCY)", value: fmtMoney(totals.excl), icon: "tabler:coins", tone: "lime" },
            { label: "Net Incl. VAT (LCY)", value: fmtMoney(totals.incl), icon: "tabler:receipt-tax", tone: "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating posted invoices and debit notes..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No posted documents for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing posted between ${periodText}. Try another period or fewer filters.`
              : "Summary lists each document; Detailed shows the lines of every document."
          }
        />
      ) : (
        <div className="space-y-4">
          {!detailed ? (
            <GroupCard
              icon="tabler:file-invoice"
              title="Posted documents"
              subtitle={`${periodText} · ${documents.length} ${documents.length === 1 ? "document" : "documents"} · ${
                totals.suppliers
              } ${totals.suppliers === 1 ? "supplier" : "suppliers"}${companyName ? ` · ${companyName}` : ""}`}
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className={rkHeadRow}>
                    <th className={`${rkTh} pl-5`}>Type</th>
                    <th className={rkTh}>Date</th>
                    <th className={rkTh}>Document No.</th>
                    <th className={rkTh}>Order No.</th>
                    <th className={rkTh}>Supplier</th>
                    <th className={rkTh}>Supp. Doc No.</th>
                    <th className={rkTh}>City</th>
                    <th className={`${rkTh} text-center`}>Cur.</th>
                    <th className={`${rkTh} ${rkHeadStrong} text-right`}>Amount (LCY)</th>
                    <th className={`${rkTh} pr-5 text-right`}>Incl. VAT (LCY)</th>
                  </tr>
                </thead>
                <tbody className={rkBody}>
                  {documents.map((d) => (
                    <tr key={`${d.doc_type}-${d.id}`} className={rkRow}>
                      <td className="whitespace-nowrap px-3 py-2 pl-5">
                        <TypeChip type={d.doc_type} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{fmtDate(d.doc_date)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                        {d.doc_no || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-500">{d.order_no || "—"}</td>
                      <td className="min-w-[180px] px-3 py-2">
                        <span className="block text-slate-900 dark:text-slate-100">{d.supplier_name}</span>
                        <span className="block font-mono text-[10px] text-slate-400">{d.supplier_no}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{d.supp_doc_no || "—"}</td>
                      <td className="px-3 py-2">{d.city || "—"}</td>
                      <td className="px-3 py-2 text-center">
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {d.currency_code}
                        </span>
                      </td>
                      <td
                        className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${
                          Number(d.amount_lcy) < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"
                        }`}
                      >
                        {fmtMoney(d.amount_lcy)}
                      </td>
                      <td
                        className={`px-3 py-2 pr-5 text-right font-semibold tabular-nums ${
                          Number(d.amount_incl_vat_lcy) < 0 ? "text-rose-600 dark:text-rose-400" : ""
                        }`}
                      >
                        {fmtMoney(d.amount_incl_vat_lcy)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={rkFootRow}>
                    <td colSpan={8} className="px-3 py-2.5 pl-5 text-right">
                      Net Total
                    </td>
                    <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(totals.excl)}</td>
                    <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(totals.incl)}</td>
                  </tr>
                </tfoot>
              </table>
            </GroupCard>
          ) : (
            documents.map((d) => {
              const key = `${d.doc_type}-${d.id}`;
              const isCollapsed = Boolean(collapsed[key]);
              const lines = d.lines ?? [];
              const isDn = d.doc_type === "Debit Note";
              return (
                <GroupCard
                  key={key}
                  icon={isDn ? "tabler:receipt-refund" : "tabler:file-invoice"}
                  title={
                    <>
                      <span className="font-mono text-emerald-800 dark:text-emerald-400">{d.doc_no}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {d.supplier_name}
                    </>
                  }
                  subtitle={`${d.doc_type} · ${fmtDate(d.doc_date)}${d.supp_doc_no ? ` · Supp. doc ${d.supp_doc_no}` : ""}${
                    d.order_no ? ` · Order ${d.order_no}` : ""
                  }`}
                  chips={[
                    { text: d.currency_code, tone: "teal" },
                    { text: `Incl. VAT ${fmtMoney(d.amount_incl_vat_lcy)}`, tone: isDn ? "rose" : "amber" },
                    { text: `Amount ${fmtMoney(d.amount_lcy)}`, tone: "solid" },
                  ]}
                  collapsed={isCollapsed}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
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
                            No lines on this document.
                          </td>
                        </tr>
                      ) : (
                        lines.map((l) => (
                          <tr key={l.id} className={rkRow}>
                            <td className="whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                              {l.code || "—"}
                            </td>
                            <td className="min-w-[200px] px-3 py-2 text-slate-900 dark:text-slate-100">{l.description}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmtQty(l.quantity)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(l.unit_cost)}</td>
                            <td
                              className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${
                                Number(l.amount_lcy) < 0 ? "text-rose-600" : "text-emerald-800 dark:text-emerald-400"
                              }`}
                            >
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
                          Document Total
                        </td>
                        <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(d.amount_lcy)}</td>
                        <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(d.amount_incl_vat_lcy)}</td>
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
              { label: `Invoices (${totals.invCount})`, value: fmtMoney(totals.invExcl) },
              { label: `Debit Notes (${totals.dnCount})`, value: fmtMoney(totals.dnExcl), tone: "text-rose-200" },
              { label: "Net Incl. VAT (LCY)", value: fmtMoney(totals.incl), tone: "text-amber-200" },
              { label: "Net Excl. VAT (LCY)", value: fmtMoney(totals.excl), tone: "text-emerald-100" },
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

/* "use client";

import { useState } from "react";
import {
  Search,
  RotateCcw,
  FileText,
  Download,
  FileSpreadsheet,
  FileCode,
  Printer,
  ChevronDown,
} from "lucide-react";

import { DatePicker } from "@/components/ui/date-picker";
import { format, startOfDay } from "date-fns";
import { Button } from "@/components/ui/button";
import * as XLSX from "xlsx";

// Shared Modals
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

type DocumentLine = {
  id: string;
  code: string;
  description: string;
  quantity: number;
  unit_cost: number;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
};

type PostedDocHeader = {
  id: string;
  doc_type: "Invoice" | "Debit Note";
  doc_date: string;
  doc_no: string;
  order_no: string;
  supplier_no: string;
  supplier_name: string;
  supp_doc_no: string;
  city: string;
  currency_code: string;
  amount_lcy: number;
  amount_incl_vat_lcy: number;
  lines?: DocumentLine[];
};

type ReportMeta = {
  title: string;
  start_date: string;
  end_date: string;
  doc_type: string;
  view_mode: "summary" | "detailed";
  total_records: number;
  total_amount_lcy: number;
  total_amount_incl_vat_lcy: number;
};

export default function PostedInvoicesAndDebitNotesReport() {
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Bounds & Control
  const [fromDate, setFromDate] = useState<Date | undefined>();
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [docType, setDocType] = useState<"Both" | "Invoices" | "Debit Notes">("Both");
  const [viewMode, setViewMode] = useState<"summary" | "detailed">("summary");

  // Filter Lookups
  const [selectedPurchasers, setSelectedPurchasers] = useState<Employee[]>([]);
  const [selectedSuppliers, setSelectedSuppliers] = useState<SupplierLookupItem[]>([]);
  const [selectedItems, setSelectedItems] = useState<ItemLookupRecord[]>([]);
  const [selectedGlAccounts, setSelectedGlAccounts] = useState<GLAccountLookupRecord[]>([]);

  // Modal Visibility States
  const [purchaserModalOpen, setPurchaserModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [glModalOpen, setGlModalOpen] = useState(false);

  // Dropdown States
  const [addFilterMenuOpen, setAddFilterMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Active Additional Filter Display Flags
  const [showItemFilter, setShowItemFilter] = useState(false);
  const [showGlFilter, setShowGlFilter] = useState(false);

  // Results
  const [meta, setMeta] = useState<ReportMeta | null>(null);
  const [documents, setDocuments] = useState<PostedDocHeader[]>([]);

  const handleGenerateReport = async () => {
    if (!fromDate || !toDate) {
      setValidationError("Both 'From Date' and 'To Date' are mandatory parameters.");
      return;
    }
    setValidationError(null);

    try {
      setLoading(true);
      const params = new URLSearchParams({
        startDate: format(fromDate, "yyyy-MM-dd"),
        endDate: format(toDate, "yyyy-MM-dd"),
        docType,
        viewMode,
      });

      if (selectedPurchasers.length > 0) {
        params.append("purchaserIds", selectedPurchasers.map((p) => p.id).join(","));
      }
      if (selectedSuppliers.length > 0) {
        params.append("supplierIds", selectedSuppliers.map((s) => s.id).join(","));
      }
      if (showItemFilter && selectedItems.length > 0) {
        params.append("itemIds", selectedItems.map((i) => i.id).join(","));
      }
      if (showGlFilter && selectedGlAccounts.length > 0) {
        params.append("glAccountIds", selectedGlAccounts.map((g) => g.id).join(","));
      }

      const res = await fetch(
        `/api/reports/posted-purchase-invoices-debit-notes?${params.toString()}`
      );
      if (!res.ok) throw new Error("Failed to fetch report data.");

      const json = await res.json();
      setMeta(json.data.report_meta);
      setDocuments(json.data.documents || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setFromDate(undefined);
    setToDate(startOfDay(new Date()));
    setDocType("Both");
    setViewMode("summary");
    setSelectedPurchasers([]);
    setSelectedSuppliers([]);
    setSelectedItems([]);
    setSelectedGlAccounts([]);
    setShowItemFilter(false);
    setShowGlFilter(false);
    setMeta(null);
    setDocuments([]);
    setValidationError(null);
  };

  const formatCurrency = (val: number | string) => {
    const num = Number(val || 0);
    return num.toLocaleString("en-GB", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const formatDate = (date: Date | string | null | undefined) => {
    if (!date) return "";
    try {
      return format(new Date(date), "dd/MM/yyyy");
    } catch {
      return "";
    }
  };

  // Export to Excel
  const exportToExcel = () => {
    if (documents.length === 0) return;
    const formattedData = documents.map((d) => ({
      Type: d.doc_type,
      "Document Date": formatDate(d.doc_date),
      "Document No": d.doc_no,
      "Order No": d.order_no || "—",
      "Supplier No": d.supplier_no,
      "Supplier Name": d.supplier_name,
      "Supp. Doc No": d.supp_doc_no || "—",
      City: d.city || "—",
      "Amount (LCY)": d.amount_lcy,
      "Amount Incl VAT (LCY)": d.amount_incl_vat_lcy,
    }));

    const worksheet = XLSX.utils.json_to_sheet(formattedData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Posted Invoices & DNs");
    XLSX.writeFile(
      workbook,
      `Posted_Invoices_DNs_${format(new Date(), "yyyyMMdd")}.xlsx`
    );
    setExportMenuOpen(false);
  };

  return (
    <div className="w-full p-4 space-y-6">

      <div className="bg-[#0f380a] text-white p-5 rounded-lg shadow-md space-y-4">
        {validationError && (
          <div className="bg-red-500/20 border border-red-500/50 text-red-200 px-3 py-1.5 rounded text-xs font-medium">
            ⚠️ {validationError}
          </div>
        )}


        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs">

            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-200">
                Date <span className="text-red-400">*</span>
              </label>
              <DatePicker
                value={fromDate}
                onChange={(d) => {
                  setFromDate(d);
                  if (d && toDate) setValidationError(null);
                }}
                maxDate={toDate || new Date()}
                className={`w-36 bg-white text-slate-900 border px-2 py-1.5 rounded text-xs focus:outline-none ${
                  !fromDate && validationError ? "border-red-500 ring-1 ring-red-500" : "border-emerald-800"
                }`}
              />
              <DatePicker
                value={toDate}
                onChange={(d) => {
                  setToDate(d);
                  if (fromDate && d) setValidationError(null);
                }}
                minDate={fromDate}
                maxDate={new Date()}
                className={`w-36 bg-white text-slate-900 border px-2 py-1.5 rounded text-xs focus:outline-none ${
                  !toDate && validationError ? "border-red-500 ring-1 ring-red-500" : "border-emerald-800"
                }`}
              />
            </div>


            <div className="relative">
              <button
                onClick={() => setAddFilterMenuOpen(!addFilterMenuOpen)}
                className="bg-emerald-900/60 hover:bg-emerald-800 text-white font-medium px-3 py-1.5 rounded border border-emerald-700/50 flex items-center gap-1 transition text-xs"
              >
                Add Filter(s) <ChevronDown className="h-3 w-3" />
              </button>

              {addFilterMenuOpen && (
                <div className="absolute left-0 mt-1 w-48 bg-white text-slate-800 rounded shadow-lg border border-slate-200 py-1 z-30 text-xs">
                  <button
                    onClick={() => {
                      setShowItemFilter(true);
                      setAddFilterMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-100 font-medium"
                  >
                    + Item Filter
                  </button>
                  <button
                    onClick={() => {
                      setShowGlFilter(true);
                      setAddFilterMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-100 font-medium"
                  >
                    + G/L Account Filter
                  </button>
                </div>
              )}
            </div>
          </div>


          <div className="flex items-center gap-2">
            <Button
              onClick={handleGenerateReport}
              disabled={loading}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-1.5 rounded flex items-center gap-1.5 transition text-xs shadow"
            >
              <Search className="h-3.5 w-3.5" /> {loading ? "Generating..." : "Generate Report"}
            </Button>
            <Button
              onClick={handleClearFilters}
              className="bg-zinc-600 hover:bg-zinc-700 text-white font-medium px-3 py-1.5 rounded flex items-center gap-1.5 transition text-xs shadow"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Clear Filter
            </Button>
            <Button
              onClick={() => window.print()}
              disabled={documents.length === 0}
              className="bg-zinc-700 hover:bg-zinc-800 text-white font-medium px-3 py-1.5 rounded flex items-center gap-1.5 transition text-xs shadow disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print Preview
            </Button>

            <div className="relative">
              <Button
                disabled={documents.length === 0}
                onClick={() => setExportMenuOpen(!exportMenuOpen)}
                className="bg-zinc-700 hover:bg-zinc-800 text-white font-medium px-3 py-1.5 rounded flex items-center gap-1.5 transition text-xs shadow disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> Export As <ChevronDown className="h-3 w-3" />
              </Button>

              {exportMenuOpen && documents.length > 0 && (
                <div className="absolute right-0 mt-1 w-40 bg-white border border-slate-200 rounded shadow-lg z-30 py-1 text-xs text-slate-800">
                  <button
                    onClick={exportToExcel}
                    className="w-full text-left px-3 py-2 hover:bg-slate-100 flex items-center gap-2"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Excel (.xlsx)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>


        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2">

          <div className="flex items-center gap-3">
            <label className="w-32 font-semibold text-slate-200">Select Purchaser(s)</label>
            <div
              className="relative flex-1 cursor-pointer"
              onClick={() => setPurchaserModalOpen(true)}
            >
              <input
                readOnly
                placeholder="All Purchasers"
                value={selectedPurchasers.length ? `${selectedPurchasers.length} Purchaser(s)` : ""}
                className="w-full bg-white text-slate-800 rounded px-2.5 py-1.5 pr-8 focus:outline-none cursor-pointer select-none text-xs"
              />
              <span className="absolute right-2.5 top-1.5 text-slate-400 pointer-events-none">❐</span>
            </div>
          </div>


          <div className="flex items-center gap-3">
            <label className="w-32 font-semibold text-slate-200">Select Supplier(s)</label>
            <div
              className="relative flex-1 cursor-pointer"
              onClick={() => setSupplierModalOpen(true)}
            >
              <input
                readOnly
                placeholder="All Suppliers"
                value={selectedSuppliers.length ? `${selectedSuppliers.length} Supplier(s)` : ""}
                className="w-full bg-white text-slate-800 rounded px-2.5 py-1.5 pr-8 focus:outline-none cursor-pointer select-none text-xs"
              />
              <span className="absolute right-2.5 top-1.5 text-slate-400 pointer-events-none">❐</span>
            </div>
          </div>


          <div className="flex items-center gap-3">
            <label className="w-32 font-semibold text-slate-200">Document Type</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as "Both" | "Invoices" | "Debit Notes")}
              className="flex-1 h-8 rounded border-0 bg-white px-2.5 text-xs text-slate-900 outline-none cursor-pointer"
            >
              <option value="Both">Both</option>
              <option value="Invoices">Invoices Only</option>
              <option value="Debit Notes">Debit Notes Only</option>
            </select>
          </div>


          {showItemFilter && (
            <div className="flex items-center gap-3">
              <label className="w-32 font-semibold text-slate-200">Select Item(s)</label>
              <div className="relative flex-1 cursor-pointer" onClick={() => setItemModalOpen(true)}>
                <input
                  readOnly
                  placeholder="All Items"
                  value={selectedItems.length ? `${selectedItems.length} Item(s)` : ""}
                  className="w-full bg-white text-slate-800 rounded px-2.5 py-1.5 pr-8 focus:outline-none cursor-pointer select-none text-xs"
                />
                <span className="absolute right-2.5 top-1.5 text-slate-400 pointer-events-none">❐</span>
              </div>
            </div>
          )}

   
          {showGlFilter && (
            <div className="flex items-center gap-3">
              <label className="w-32 font-semibold text-slate-200">Select G/L Account(s)</label>
              <div className="relative flex-1 cursor-pointer" onClick={() => setGlModalOpen(true)}>
                <input
                  readOnly
                  placeholder="All G/L Accounts"
                  value={selectedGlAccounts.length ? `${selectedGlAccounts.length} Account(s)` : ""}
                  className="w-full bg-white text-slate-800 rounded px-2.5 py-1.5 pr-8 focus:outline-none cursor-pointer select-none text-xs"
                />
                <span className="absolute right-2.5 top-1.5 text-slate-400 pointer-events-none">❐</span>
              </div>
            </div>
          )}
        </div>


        <div className="flex items-center gap-6 pt-1 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="viewMode"
              value="summary"
              checked={viewMode === "summary"}
              onChange={() => setViewMode("summary")}
              className="accent-emerald-500"
            />
            Summary
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="viewMode"
              value="detailed"
              checked={viewMode === "detailed"}
              onChange={() => setViewMode("detailed")}
              className="accent-emerald-500"
            />
            Detailed
          </label>
        </div>
      </div>


      <div className="bg-white rounded-lg shadow border border-slate-200 overflow-hidden flex flex-col">
   
        <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
          <div>
            <h1 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="text-emerald-700 h-4 w-4" /> Posted Purchase Invoices and Debit Notes
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Statement Bounds:{" "}
              <span className="font-semibold text-slate-700">{formatDate(fromDate) || "Required"}</span> to{" "}
              <span className="font-semibold text-slate-700">{formatDate(toDate) || "Required"}</span>
            </p>
          </div>
        </div>

  
        {viewMode === "summary" && (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-slate-600 font-bold sticky top-0">
                <tr>
                  <th className="p-3">Doc Type</th>
                  <th className="p-3">Doc Date</th>
                  <th className="p-3">Doc No</th>
                  <th className="p-3">Order No</th>
                  <th className="p-3">Supplier No</th>
                  <th className="p-3 min-w-[160px]">Supplier Name</th>
                  <th className="p-3">Supp Doc No</th>
                  <th className="p-3">City</th>
                  <th className="p-3 text-right">Amount (LCY)</th>
                  <th className="p-3 text-right">Amount Incl VAT (LCY)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px] text-slate-700 font-mono">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="p-12 text-center font-sans text-xs text-slate-400 italic">
                      Executing statement ledger aggregation...
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-12 text-center font-sans text-xs text-slate-400 italic">
                      No posted purchase invoices or debit notes found for specified parameters.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => (
                    <tr key={`${doc.doc_type}-${doc.id}`} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-sans">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            doc.doc_type === "Invoice"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {doc.doc_type}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">{formatDate(doc.doc_date)}</td>
                      <td className="p-3 font-semibold text-emerald-800 whitespace-nowrap">{doc.doc_no}</td>
                      <td className="p-3 whitespace-nowrap">{doc.order_no || "—"}</td>
                      <td className="p-3 whitespace-nowrap">{doc.supplier_no}</td>
                      <td className="p-3 font-sans font-medium text-slate-900 max-w-[200px] truncate">
                        {doc.supplier_name}
                      </td>
                      <td className="p-3 whitespace-nowrap">{doc.supp_doc_no || "—"}</td>
                      <td className="p-3 font-sans text-slate-600">{doc.city || "—"}</td>
                      <td
                        className={`p-3 text-right font-bold tabular-nums ${
                          doc.amount_lcy < 0 ? "text-rose-600" : "text-slate-900"
                        }`}
                      >
                        {formatCurrency(doc.amount_lcy)}
                      </td>
                      <td
                        className={`p-3 text-right font-bold tabular-nums ${
                          doc.amount_incl_vat_lcy < 0 ? "text-rose-600" : "text-emerald-800"
                        }`}
                      >
                        {formatCurrency(doc.amount_incl_vat_lcy)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}


        {viewMode === "detailed" && (
          <div className="p-4 space-y-6">
            {documents.map((doc) => (
              <div key={`${doc.doc_type}-${doc.id}`} className="border border-slate-200 rounded overflow-hidden">
                <div className="bg-slate-100 p-3 flex flex-wrap justify-between text-xs font-semibold text-slate-800 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        doc.doc_type === "Invoice"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {doc.doc_type}
                    </span>
                    <span>Doc No: <span className="text-emerald-800">{doc.doc_no}</span></span>
                  </div>
                  <div>Supplier: {doc.supplier_name} ({doc.supplier_no})</div>
                  <div>Date: {formatDate(doc.doc_date)}</div>
                  <div>Supp Doc: {doc.supp_doc_no || "—"}</div>
                </div>

                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-semibold">
                    <tr>
                      <th className="p-2 pl-4">Item/Account Code</th>
                      <th className="p-2">Description</th>
                      <th className="p-2 text-right">Quantity</th>
                      <th className="p-2 text-right">Unit Cost</th>
                      <th className="p-2 text-right">Amount (LCY)</th>
                      <th className="p-2 text-right pr-4">Amount Incl VAT (LCY)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                    {doc.lines?.map((line) => (
                      <tr key={line.id}>
                        <td className="p-2 pl-4 font-sans font-medium text-slate-800">{line.code}</td>
                        <td className="p-2 font-sans text-slate-600">{line.description}</td>
                        <td className="p-2 text-right">{line.quantity}</td>
                        <td className="p-2 text-right">{formatCurrency(line.unit_cost)}</td>
                        <td className="p-2 text-right font-bold">{formatCurrency(line.amount_lcy)}</td>
                        <td className="p-2 text-right pr-4 font-bold text-emerald-800">
                          {formatCurrency(line.amount_incl_vat_lcy)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}

  
        {meta && documents.length > 0 && (
          <div className="bg-slate-50 p-4 border-t border-slate-200 flex flex-col sm:flex-row gap-4 justify-between items-end sm:items-center text-xs font-semibold text-slate-600">
            <div>
              Total Records: <span className="text-slate-900 font-bold">{meta.total_records}</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-4 sm:gap-8 bg-white border border-slate-200 px-4 py-2.5 rounded shadow-sm text-right">
              <div>
                Net Total Amount (LCY):{" "}
                <span className="text-slate-900 font-bold font-mono ml-1">
                  {formatCurrency(meta.total_amount_lcy)}
                </span>
              </div>
              <div className="border-t sm:border-t-0 sm:border-l border-slate-200 pt-2 sm:pt-0 sm:pl-8">
                Net Total Incl VAT (LCY):{" "}
                <span className="text-emerald-800 font-bold font-mono ml-1">
                  {formatCurrency(meta.total_amount_incl_vat_lcy)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>


      <SupplierLookupModal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        multiple={true}
        onSelect={() => {}}
        onSelectMultiple={(suppliers) => setSelectedSuppliers(suppliers)}
      />

      <SalespersonLookupModal
        open={purchaserModalOpen}
        onClose={() => setPurchaserModalOpen(false)}
        multiple={true}
        onSelect={() => {}}
        onSelectMultiple={(purchasers) => setSelectedPurchasers(purchasers)}
      />

      <ItemLookupModal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        multiple={true}
        onSelect={() => {}}
        onSelectMultiple={(items) => setSelectedItems(items)}
      />

      <GLAccountLookupModal
              open={glModalOpen}
              onClose={() => setGlModalOpen(false)}
              multiple={true}
              onSelect={() => {}}
              onSelectMultiple={(accounts) => setSelectedGlAccounts(accounts)}
            />
    </div>
  );
} */
