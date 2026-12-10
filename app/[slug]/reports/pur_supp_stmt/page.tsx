// app/[slug]/reports/pur_supp_stmt/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import SupplierLookupModal, {
  SupplierLookupItem,
} from "@/app/components/shared/modals/SupplierLookupModal";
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

type StatementEntry = {
  id: string;
  posting_date: string;
  due_date: string | null;
  document_type: string;
  document_no: string;
  external_doc_no: string;
  currency_code: string;
  original_amount: number;
  settled_amount: number;
  outstanding_amount: number;
  running_balance: number;
};

type AgeingSummary = {
  currency_code: string;
  b0_30: number;
  b31_60: number;
  b61_90: number;
  b91_120: number;
  b_over_120: number;
  total: number;
};

type SupplierStatementGroup = {
  vendor_id: string;
  vendor_no: string;
  vendor_name: string;
  country: string;
  currency_code: string;
  company_bank_info: {
    bank_name: string;
    account_name: string;
    sort_code: string;
    account_no: string;
    vat_reg_no: string;
    payment_terms: string;
  };
  entries: StatementEntry[];
  total_outstanding: number;
  ageing_summary: AgeingSummary[];
};

const BUCKETS: { key: keyof Omit<AgeingSummary, "currency_code" | "total">; label: string; bar: string; text: string }[] = [
  { key: "b0_30", label: "0 – 30 days", bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" },
  { key: "b31_60", label: "31 – 60 days", bar: "bg-lime-500", text: "text-lime-700 dark:text-lime-400" },
  { key: "b61_90", label: "61 – 90 days", bar: "bg-amber-400", text: "text-amber-700 dark:text-amber-400" },
  { key: "b91_120", label: "91 – 120 days", bar: "bg-orange-500", text: "text-orange-700 dark:text-orange-400" },
  { key: "b_over_120", label: "Over 120 days", bar: "bg-rose-500", text: "text-rose-700 dark:text-rose-400" },
];

function AgeBar({ values }: { values: number[] }) {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
      {total > 0 &&
        values.map((v, i) =>
          v > 0 ? <div key={BUCKETS[i].key} className={BUCKETS[i].bar} style={{ width: `${(v / total) * 100}%` }} /> : null,
        )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function SupplierStatementReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [asOfDate, setAsOfDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [selectedSuppliers, setSelectedSuppliers] = useState<SupplierLookupItem[]>([]);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);

  const [statements, setStatements] = useState<SupplierStatementGroup[]>([]);
  const [generatedAsOf, setGeneratedAsOf] = useState<Date | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleGenerateReport = async () => {
    if (!asOfDate) {
      setValidationError("Please choose the 'As at' date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("asOfDate", format(asOfDate, "yyyy-MM-dd"));
      if (selectedSuppliers.length) query.append("supplierIds", selectedSuppliers.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/supplier-statement?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the supplier statements.");

      setStatements(json.data || []);
      setGeneratedAsOf(asOfDate);
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setAsOfDate(startOfDay(new Date()));
    setSelectedSuppliers([]);
    setStatements([]);
    setGeneratedAsOf(null);
    setValidationError(null);
    setLoadError(null);
  };

  const hasData = statements.length > 0;
  const asOfText = fmtDate(generatedAsOf);

  /* Outstanding per currency, open documents and overdue documents */
  const summary = useMemo(() => {
    const byCurrency = new Map<string, number>();
    let docs = 0;
    let overdue = 0;
    const asOf = generatedAsOf ?? new Date();
    statements.forEach((s) => {
      byCurrency.set(s.currency_code, (byCurrency.get(s.currency_code) ?? 0) + Number(s.total_outstanding || 0));
      s.entries.forEach((e) => {
        docs += 1;
        if (e.due_date && new Date(e.due_date) < asOf && Number(e.outstanding_amount) !== 0) overdue += 1;
      });
    });
    return { byCurrency: [...byCurrency.entries()], docs, overdue };
  }, [statements, generatedAsOf]);

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();
    const rows: Record<string, string | number>[] = [];
    statements.forEach((stmt) =>
      stmt.entries.forEach((e) =>
        rows.push({
          Supplier: `${stmt.vendor_name} (${stmt.vendor_no})`,
          "Posting Date": fmtDate(e.posting_date),
          "Document Type": docLabel(e.document_type),
          "Document No": e.document_no,
          "Supplier Ref. No.": e.external_doc_no,
          Currency: e.currency_code,
          "Original Amount": e.original_amount,
          "Settled Amount": e.settled_amount,
          "Outstanding Amount": e.outstanding_amount,
          "Due Date": fmtDate(e.due_date),
          Balance: e.running_balance,
        }),
      ),
    );
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Supplier Statements");
    XLSX.writeFile(workbook, `Supplier_Statement_${format(new Date(), "yyyyMMdd")}.xlsx`);
  };

  const singleCurrency = summary.byCurrency.length === 1 ? summary.byCurrency[0] : null;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Supplier Statement" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:file-text"
        title="Supplier Statement"
        subtitle="Statement of account for the selected suppliers, with ageing."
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
        <Field label="As at Date" required>
          <DatePicker
            value={asOfDate}
            onChange={(d) => {
              setAsOfDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Supplier(s)" wide>
          <LookupField
            value={selectedSuppliers.map((s) => [s.supplier_code, s.name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All suppliers with an open balance"
            count={selectedSuppliers.length}
            onOpen={() => setSupplierModalOpen(true)}
            onClear={() => setSelectedSuppliers([])}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && (
        <KpiTiles
          items={[
            { label: "Suppliers", value: statements.length.toLocaleString("en-GB"), icon: "tabler:building-store", tone: "emerald" },
            { label: "Open Documents", value: summary.docs.toLocaleString("en-GB"), icon: "tabler:file-invoice", tone: "teal" },
            {
              label: singleCurrency ? `Outstanding (${singleCurrency[0]})` : "Currencies",
              value: singleCurrency ? fmtMoney(singleCurrency[1]) : summary.byCurrency.length.toLocaleString("en-GB"),
              icon: "tabler:coins",
              tone: "lime",
            },
            { label: "Overdue Documents", value: summary.overdue.toLocaleString("en-GB"), icon: "tabler:alert-triangle", tone: summary.overdue ? "rose" : "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating supplier statements..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generatedAsOf ? "No open supplier balances for these filters." : "Set your filters and generate the statements."}
          hint={
            generatedAsOf
              ? `Nothing outstanding as at ${asOfText}.`
              : "One statement per supplier, with your bank details, the open documents and an ageing summary."
          }
        />
      ) : (
        <div className="space-y-4">
          {statements.map((stmt) => {
            const isCollapsed = Boolean(collapsed[stmt.vendor_id]);
            const bank = stmt.company_bank_info;
            return (
              <GroupCard
                key={stmt.vendor_id}
                icon="tabler:file-text"
                title={
                  <>
                    <span className="font-mono text-emerald-800 dark:text-emerald-400">{stmt.vendor_no}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    {stmt.vendor_name}
                  </>
                }
                subtitle={`As at ${asOfText}${stmt.country ? ` · ${stmt.country}` : ""} · ${stmt.entries.length} ${
                  stmt.entries.length === 1 ? "document" : "documents"
                }`}
                chips={[
                  { text: stmt.currency_code, tone: "teal" },
                  { text: `Outstanding ${fmtMoney(stmt.total_outstanding)}`, tone: "solid" },
                ]}
                collapsed={isCollapsed}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [stmt.vendor_id]: !prev[stmt.vendor_id] }))}
              >
                {/* Statement header: supplier / our details */}
                <div className="grid gap-3 border-b border-emerald-100 px-5 py-4 text-xs sm:grid-cols-2 dark:border-emerald-900/40">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                    <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <Icon icon="tabler:building-store" className="h-3.5 w-3.5" />
                      Supplier
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{stmt.vendor_name}</p>
                    <p className="text-slate-500">
                      {stmt.vendor_no}
                      {stmt.country ? ` · ${stmt.country}` : ""}
                    </p>
                    {bank?.payment_terms && <p className="mt-1 text-slate-600 dark:text-slate-300">Payment terms: {bank.payment_terms}</p>}
                  </div>
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                    <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      <Icon icon="tabler:building-bank" className="h-3.5 w-3.5" />
                      {companyName || "Our details"}
                    </p>
                    {bank?.account_name && <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">{bank.account_name}</p>}
                    <p className="text-slate-600 dark:text-slate-300">
                      {[
                        bank?.bank_name && `Bank: ${bank.bank_name}`,
                        bank?.sort_code && `Sort code: ${bank.sort_code}`,
                        bank?.account_no && `Account: ${bank.account_no}`,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                    {bank?.vat_reg_no && <p className="text-slate-600 dark:text-slate-300">VAT reg. no: {bank.vat_reg_no}</p>}
                  </div>
                </div>

                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={rkHeadRow}>
                      <th className={`${rkTh} pl-5`}>Posting Date</th>
                      <th className={rkTh}>Document Type</th>
                      <th className={rkTh}>Document No.</th>
                      <th className={rkTh}>Supplier Ref.</th>
                      <th className={rkTh}>Due Date</th>
                      <th className={`${rkTh} text-center`}>Cur.</th>
                      <th className={`${rkTh} text-right`}>Original</th>
                      <th className={`${rkTh} text-right`}>Settled</th>
                      <th className={`${rkTh} ${rkHeadStrong} text-right`}>Outstanding</th>
                      <th className={`${rkTh} pr-5 text-right`}>Balance</th>
                    </tr>
                  </thead>
                  <tbody className={rkBody}>
                    {stmt.entries.map((e) => {
                      const overdue =
                        e.due_date && generatedAsOf && new Date(e.due_date) < generatedAsOf && Number(e.outstanding_amount) !== 0;
                      return (
                        <tr key={e.id} className={rkRow}>
                          <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(e.posting_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {docLabel(e.document_type)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                            {e.document_no || "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-slate-500">{e.external_doc_no || "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {fmtDate(e.due_date)}
                            {overdue && (
                              <span className="ml-1.5 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                                Overdue
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {e.currency_code}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(e.original_amount, { dash: true })}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-500">{fmtMoney(e.settled_amount, { dash: true })}</td>
                          <td className="bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400">
                            {fmtMoney(e.outstanding_amount, { dash: true })}
                          </td>
                          <td className="px-3 py-2 pr-5 text-right font-semibold tabular-nums">{fmtMoney(e.running_balance)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className={rkFootRow}>
                      <td colSpan={8} className="px-3 py-2.5 pl-5 text-right">
                        Total Outstanding
                      </td>
                      <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(stmt.total_outstanding)}</td>
                      <td className="px-3 py-2.5 pr-5" />
                    </tr>
                  </tfoot>
                </table>

                {/* Ageing summary */}
                {stmt.ageing_summary?.length > 0 && (
                  <div className="space-y-3 border-t border-emerald-100 px-5 py-4 dark:border-emerald-900/40">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Ageing summary</p>
                    {stmt.ageing_summary.map((a) => (
                      <div key={a.currency_code} className="space-y-2">
                        <div className="flex items-center gap-3">
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {a.currency_code}
                          </span>
                          <div className="flex-1">
                            <AgeBar values={BUCKETS.map((b) => Number(a[b.key] || 0))} />
                          </div>
                          <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">{fmtMoney(a.total)}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          {BUCKETS.map((b) => (
                            <div key={b.key} className="rounded-lg border border-slate-200/80 px-2.5 py-1.5 dark:border-slate-800">
                              <p className="flex items-center gap-1.5 text-[10px] font-medium text-slate-500">
                                <span className={`h-2 w-2 rounded-sm ${b.bar}`} />
                                {b.label}
                              </p>
                              <p className={`text-xs font-bold tabular-nums ${Number(a[b.key]) ? b.text : "text-slate-400"}`}>
                                {fmtMoney(a[b.key], { dash: true })}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </GroupCard>
            );
          })}

          <GrandTotalPanel
            title={`Total outstanding as at ${asOfText}`}
            items={summary.byCurrency.map(([code, total]) => ({ label: `In ${code}`, value: fmtMoney(total) }))}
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
    </div>
  );
}
