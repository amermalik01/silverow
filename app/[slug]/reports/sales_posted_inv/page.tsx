// app/[slug]/reports/sales_posted_inv/page.tsx

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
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

type DocumentTypeFilter = "both" | "sales invoices" | "posted credit notes";
type ChannelOption = "Both" | "Include" | "Exclude";
type GroupBy = "list" | "customer" | "salesperson";

interface TransactionItem {
  id: string;
  posting_date: string;
  document_type: "Invoice" | "Credit Note";
  document_no: string;
  customer_no: string;
  customer_name: string;
  salesperson_name: string;
  finance_channel: boolean;
  insurance_channel: boolean;
  amount_excluding_vat: number;
  vat_amount: number;
  amount_including_vat: number;
}

type Generated = { from: Date; to: Date; documentType: DocumentTypeFilter };

const isCredit = (t: TransactionItem) => t.document_type === "Credit Note";
/** Credit notes reduce sales: always count them as negative, whatever sign the API sends. */
const signed = (t: TransactionItem, v: number | string | null | undefined) => {
  const n = Math.abs(Number(v || 0));
  return isCredit(t) ? -n : n;
};

const sumOf = (rows: TransactionItem[]) =>
  rows.reduce(
    (acc, t) => {
      acc.excl += signed(t, t.amount_excluding_vat);
      acc.vat += signed(t, t.vat_amount);
      acc.incl += signed(t, t.amount_including_vat);
      return acc;
    },
    { excl: 0, vat: 0, incl: 0 },
  );

const employeeLabel = (e: Employee) => [e.employee_code, e.display_name].filter(Boolean).join(" - ");

const DOC_LABEL: Record<DocumentTypeFilter, string> = {
  both: "invoices & credit notes",
  "sales invoices": "invoices only",
  "posted credit notes": "credit notes only",
};

function TypeChip({ t }: { t: TransactionItem }) {
  return isCredit(t) ? (
    <span className="whitespace-nowrap rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
      Credit Note
    </span>
  ) : (
    <span className="whitespace-nowrap rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
      Invoice
    </span>
  );
}

function FlagChip({ on }: { on: boolean }) {
  return on ? (
    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
      ✓
    </span>
  ) : (
    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[11px] text-slate-400 dark:bg-slate-800">
      ✗
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function PostedSalesInvoiceAndCreditNoteReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [documentType, setDocumentType] = useState<DocumentTypeFilter>("both");
  const [financeOption, setFinanceOption] = useState<ChannelOption>("Both");
  const [insuranceOption, setInsuranceOption] = useState<ChannelOption>("Both");
  const [selectedSalespersons, setSelectedSalespersons] = useState<Employee[]>([]);
  const [salespersonModalOpen, setSalespersonModalOpen] = useState(false);
  const [showMore, setShowMore] = useState(true);

  // Results
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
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
      const query = new URLSearchParams({
        fromDate: format(fromDate, "yyyy-MM-dd"),
        toDate: format(toDate, "yyyy-MM-dd"),
        documentType,
        finance: financeOption,
        insurance: insuranceOption,
        salespersons: selectedSalespersons.map((s) => s.id).join(","),
      });

      const res = await fetch(`/api/reports/posted-sales-transactions?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the posted sales invoices report.");

      setTransactions(Array.isArray(json) ? json : json.data || []);
      setGenerated({ from: fromDate, to: toDate, documentType });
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
    setDocumentType("both");
    setFinanceOption("Both");
    setInsuranceOption("Both");
    setSelectedSalespersons([]);
    setTransactions([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const stats = useMemo(() => {
    const invoices = transactions.filter((t) => !isCredit(t));
    const credits = transactions.filter(isCredit);
    return {
      invoices,
      credits,
      invoiceTotal: sumOf(invoices),
      creditTotal: sumOf(credits),
      net: sumOf(transactions),
    };
  }, [transactions]);

  const groups = useMemo(() => {
    if (groupBy === "list") return [];
    const map = new Map<string, { key: string; code: string; title: string; rows: TransactionItem[] }>();
    transactions.forEach((t) => {
      const key = groupBy === "customer" ? t.customer_no || t.customer_name : t.salesperson_name || "No salesperson";
      const g = map.get(key) ?? {
        key,
        code: groupBy === "customer" ? t.customer_no : "",
        title: groupBy === "customer" ? t.customer_name : t.salesperson_name || "No salesperson",
        rows: [],
      };
      g.rows.push(t);
      map.set(key, g);
    });
    return [...map.values()].sort((a, b) => sumOf(b.rows).excl - sumOf(a.rows).excl);
  }, [transactions, groupBy]);

  const hasData = transactions.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";

  const exportRows = () =>
    transactions.map((t) => ({
      "Posting Date": fmtDate(t.posting_date),
      "Document Type": t.document_type,
      "Document No": t.document_no,
      "Customer No": t.customer_no,
      "Customer Name": t.customer_name,
      Salesperson: t.salesperson_name || "",
      Finance: t.finance_channel ? "Yes" : "No",
      Insurance: t.insurance_channel ? "Yes" : "No",
      "Amount Excl. VAT": signed(t, t.amount_excluding_vat),
      "VAT Amount": signed(t, t.vat_amount),
      "Amount Incl. VAT": signed(t, t.amount_including_vat),
    }));

  const exportTo = (bookType: "xlsx" | "csv") => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows()), "Posted Sales");
    XLSX.writeFile(workbook, `Posted_Sales_Invoices_Credit_Notes_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  const amountClass = (t: TransactionItem) => (isCredit(t) ? "text-rose-600 dark:text-rose-400" : "");

  const renderDocsTable = (rows: TransactionItem[], footLabel: string) => {
    const total = sumOf(rows);
    return (
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className={rkHeadRow}>
            <th className={`${rkTh} pl-5`}>Document No.</th>
            <th className={rkTh}>Posting Date</th>
            <th className={`${rkTh} text-center`}>Type</th>
            <th className={rkTh}>Customer</th>
            <th className={rkTh}>Salesperson</th>
            <th className={`${rkTh} text-center`}>Finance</th>
            <th className={`${rkTh} text-center`}>Insurance</th>
            <th className={`${rkTh} ${rkHeadStrong} text-right`}>Excl. VAT</th>
            <th className={`${rkTh} text-right`}>VAT</th>
            <th className={`${rkTh} pr-5 text-right`}>Incl. VAT</th>
          </tr>
        </thead>
        <tbody className={rkBody}>
          {rows.map((t) => (
            <tr key={`${t.document_type}-${t.id}`} className={rkRow}>
              <td
                className={`whitespace-nowrap px-3 py-2 pl-5 font-mono font-semibold ${
                  isCredit(t) ? "text-rose-700 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"
                }`}
              >
                {t.document_no}
              </td>
              <td className="whitespace-nowrap px-3 py-2">{fmtDate(t.posting_date)}</td>
              <td className="px-3 py-2 text-center">
                <TypeChip t={t} />
              </td>
              <td className="min-w-[180px] px-3 py-2">
                <span className="block text-slate-900 dark:text-slate-100">{t.customer_name}</span>
                <span className="block font-mono text-[10px] text-slate-400">{t.customer_no}</span>
              </td>
              <td className="px-3 py-2">{t.salesperson_name || "—"}</td>
              <td className="px-3 py-2 text-center">
                <FlagChip on={Boolean(t.finance_channel)} />
              </td>
              <td className="px-3 py-2 text-center">
                <FlagChip on={Boolean(t.insurance_channel)} />
              </td>
              <td
                className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums dark:bg-emerald-950/20 ${
                  isCredit(t) ? "text-rose-600 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"
                }`}
              >
                {fmtMoney(signed(t, t.amount_excluding_vat))}
              </td>
              <td className={`px-3 py-2 text-right tabular-nums ${amountClass(t)}`}>{fmtMoney(signed(t, t.vat_amount))}</td>
              <td className={`px-3 py-2 pr-5 text-right font-semibold tabular-nums ${amountClass(t)}`}>
                {fmtMoney(signed(t, t.amount_including_vat))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={rkFootRow}>
            <td colSpan={7} className="px-3 py-2.5 pl-5 text-right">
              {footLabel}
            </td>
            <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(total.excl)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(total.vat)}</td>
            <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{fmtMoney(total.incl)}</td>
          </tr>
        </tfoot>
      </table>
    );
  };

  const countText = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Posted Sales Invoices & Credit Notes" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:file-invoice"
        title="Posted Sales Invoices & Credit Notes"
        subtitle="Posted sales documents for a period, with VAT and the net sales value."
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
            <Field label="Finance Channel">
              <Segmented
                value={financeOption}
                onChange={setFinanceOption}
                options={[
                  { value: "Both", label: "Both" },
                  { value: "Include", label: "Only" },
                  { value: "Exclude", label: "Exclude" },
                ]}
              />
            </Field>
            <Field label="Insurance Channel">
              <Segmented
                value={insuranceOption}
                onChange={setInsuranceOption}
                options={[
                  { value: "Both", label: "Both" },
                  { value: "Include", label: "Only" },
                  { value: "Exclude", label: "Exclude" },
                ]}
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
            value={documentType}
            onChange={setDocumentType}
            options={[
              { value: "both", label: "Both" },
              { value: "sales invoices", label: "Invoices" },
              { value: "posted credit notes", label: "Credit Notes" },
            ]}
          />
        </Field>
        <Field label="Salesperson(s)">
          <LookupField
            value={selectedSalespersons.map(employeeLabel).join("; ")}
            placeholder="All salespersons"
            count={selectedSalespersons.length}
            onOpen={() => setSalespersonModalOpen(true)}
            onClear={() => setSelectedSalespersons([])}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Posted Sales Invoices &amp; Credit Notes</h1>
          <p className="text-sm">
            {companyName} · {periodText} · {DOC_LABEL[generated.documentType]}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            {
              label: "Invoices",
              value: `${stats.invoices.length} · ${fmtMoney(stats.invoiceTotal.excl)}`,
              icon: "tabler:file-invoice",
              tone: "emerald",
            },
            {
              label: "Credit Notes",
              value: `${stats.credits.length} · ${fmtMoney(stats.creditTotal.excl)}`,
              icon: "tabler:receipt-refund",
              tone: "rose",
            },
            { label: "Net Excl. VAT", value: fmtMoney(stats.net.excl), icon: "tabler:coins", tone: "teal" },
            { label: "Net Incl. VAT", value: fmtMoney(stats.net.incl), icon: "tabler:receipt-tax", tone: "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Generating posted sales documents..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No posted sales documents for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `Nothing posted between ${periodText}. Try another period or fewer filters.`
              : "Show the documents as one list, or grouped by customer or by salesperson."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-xs text-slate-500">
              {periodText} · {generated ? DOC_LABEL[generated.documentType] : ""}
            </p>
            <div className="w-96">
              <Segmented
                value={groupBy}
                onChange={setGroupBy}
                options={[
                  { value: "list", label: "List" },
                  { value: "customer", label: "By customer" },
                  { value: "salesperson", label: "By salesperson" },
                ]}
              />
            </div>
          </div>

          {groupBy === "list" ? (
            <GroupCard
              icon="tabler:file-invoice"
              title="Posted sales documents"
              subtitle={`${periodText} · ${countText(transactions.length, "document", "documents")}${
                companyName ? ` · ${companyName}` : ""
              }`}
            >
              {renderDocsTable(transactions, "Net Total")}
            </GroupCard>
          ) : (
            groups.map((g) => {
              const total = sumOf(g.rows);
              const credits = g.rows.filter(isCredit).length;
              return (
                <GroupCard
                  key={g.key}
                  icon={groupBy === "customer" ? "tabler:user" : "tabler:user-star"}
                  title={
                    groupBy === "customer" ? (
                      <>
                        <span className="font-mono text-emerald-800 dark:text-emerald-400">{g.code}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        {g.title}
                      </>
                    ) : (
                      g.title
                    )
                  }
                  subtitle={countText(g.rows.length, "document", "documents")}
                  chips={[
                    ...(credits ? [{ text: countText(credits, "credit note", "credit notes"), tone: "rose" as const }] : []),
                    { text: `Net ${fmtMoney(total.excl)}`, tone: "solid" as const },
                  ]}
                  collapsed={Boolean(collapsed[g.key])}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                >
                  {renderDocsTable(g.rows, groupBy === "customer" ? "Customer Net Total" : "Salesperson Net Total")}
                </GroupCard>
              );
            })
          )}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: "Invoices Excl. VAT", value: fmtMoney(stats.invoiceTotal.excl) },
              { label: "Credit Notes Excl. VAT", value: fmtMoney(stats.creditTotal.excl), tone: "text-rose-200" },
              { label: "Net Excl. VAT", value: fmtMoney(stats.net.excl), tone: "text-emerald-100" },
              { label: "Invoices Incl. VAT", value: fmtMoney(stats.invoiceTotal.incl) },
              { label: "Net VAT", value: fmtMoney(stats.net.vat), tone: "text-amber-200" },
              { label: "Net Incl. VAT", value: fmtMoney(stats.net.incl), tone: "text-emerald-100" },
            ]}
            note="Credit notes are shown as negative amounts (in brackets) and are deducted from the totals."
          />
        </div>
      )}

      {salespersonModalOpen && (
        <SalespersonLookupModal
          open={salespersonModalOpen}
          onClose={() => setSalespersonModalOpen(false)}
          multiple={true}
          onSelectMultiple={(salespersons: Employee[]) => setSelectedSalespersons(salespersons)}
        />
      )}
    </div>
  );
}
