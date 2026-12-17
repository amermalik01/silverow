// app/components/energy/sites/components/SitePaymentSchedule.tsx
// Payment schedule, one year at a time (earlier years are kept). "Generate" splits the annual
// amount into 12 (monthly), 4 (quarterly) or 1 (annually) rows from the year's start date;
// Custom adds rows by hand. Each row can be linked to a posted sales invoice (customer) or
// purchase invoice (supplier), like the Site link on order lines.

"use client";

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Icon } from "@iconify/react";
import { addMonths, format, parseISO } from "date-fns";

import type { PaymentStatus, SitePaymentSchedule as PaymentRow, SitesFormData } from "@/types/sites";
import NumericTextInput from "@/components/ui/NumericTextInput";
import { DatePicker } from "@/components/ui/date-picker";
import SiteInvoiceLookupModal, { type SiteInvoiceRecord } from "./SiteInvoiceLookupModal";
import {
  fromPickerDate,
  siteAddButtonClass,
  siteCardClass,
  siteCellInputClass,
  SiteSectionTitle,
  siteTableWrapClass,
  siteTheadClass,
  toPickerDate,
} from "../siteStyles";

interface Props {
  site: SitesFormData;
  setSiteRec: Dispatch<SetStateAction<SitesFormData>>;
  errors: Record<string, string>;
  isReadonly?: boolean;
}

const inputClass = siteCellInputClass;
const cellClass = "border-t border-slate-100 p-2 align-top dark:border-slate-800/60";

const PERIODS: Record<string, number> = { MONTHLY: 12, QUARTERLY: 4, ANNUALLY: 1 };

const STATUS_OPTIONS: { value: PaymentStatus; label: string }[] = [
  { value: "PENDING", label: "Pending" },
  { value: "PARTIAL", label: "Partial" },
  { value: "PAID", label: "Paid" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "CANCELLED", label: "Cancelled" },
];

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const yearOf = (row: PaymentRow): number | null =>
  row.schedule_year ?? (row.due_date ? Number(row.due_date.slice(0, 4)) : null);

/** Status from the amounts (Overdue / Cancelled stay as chosen). */
function autoStatus(row: PaymentRow): PaymentStatus {
  if (row.status === "CANCELLED" || row.status === "OVERDUE") return row.status;
  const paid = Number(row.paid_amount) || 0;
  if (paid <= 0) return "PENDING";
  return paid >= (Number(row.amount) || 0) ? "PAID" : "PARTIAL";
}

function periodLabel(frequency: string, index: number, due: Date): string {
  if (frequency === "MONTHLY") return format(due, "MMMM yyyy");
  if (frequency === "QUARTERLY") return `Q${index + 1} · ${format(due, "MMM yyyy")}`;
  return `Year ${format(due, "yyyy")}`;
}

export default function SitePaymentSchedule({ site, setSiteRec, errors, isReadonly = false }: Props) {
  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const set = new Set<number>();
    site.payment_schedules.forEach((p) => {
      const y = yearOf(p);
      if (y) set.add(y);
    });
    if (set.size === 0) set.add(currentYear);
    return [...set].sort((a, b) => a - b);
  }, [site.payment_schedules, currentYear]);

  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const ys = site.payment_schedules.map(yearOf).filter((y): y is number => Boolean(y));
    return ys.includes(currentYear) || ys.length === 0 ? currentYear : Math.max(...ys);
  });
  const [extraYears, setExtraYears] = useState<number[]>([]);
  const [startDate, setStartDate] = useState<string>("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [invoiceRowIndex, setInvoiceRowIndex] = useState<number | null>(null);

  const allYears = useMemo(
    () => [...new Set([...years, ...extraYears, selectedYear])].sort((a, b) => a - b),
    [years, extraYears, selectedYear],
  );

  /* Rows of the selected year, with their index in the full list (for errors and updates) */
  const yearRows = site.payment_schedules
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => yearOf(row) === selectedYear);

  const frequency = site.payment_frequency;
  const periods = PERIODS[frequency] ?? 0;
  const annual = Number(site.contract_amount) || 0;
  const yearStart = startDate || `${selectedYear}-01-01`;
  const partySide: "SALES" | "PURCHASE" | null =
    site.payment_party_type === "CUSTOMER" ? "SALES" : site.payment_party_type === "SUPPLIER" ? "PURCHASE" : null;
  const partyLabel = [site.payment_party_code, site.payment_party_name].filter(Boolean).join(" – ");

  const money = (amount: number): string => {
    try {
      return new Intl.NumberFormat("en-GB", { style: "currency", currency: site.payment_currency || "GBP" }).format(amount);
    } catch {
      return amount.toFixed(2);
    }
  };

  const totals = yearRows.reduce(
    (acc, { row }) => {
      if (row.status === "CANCELLED") return acc;
      acc.scheduled += Number(row.amount) || 0;
      acc.paid += Number(row.paid_amount) || 0;
      return acc;
    },
    { scheduled: 0, paid: 0 },
  );
  const outstanding = Math.max(0, totals.scheduled - totals.paid);

  /* -------- changes -------- */

  const updateRow = (index: number, changes: Partial<PaymentRow>) => {
    setSiteRec((prev) => ({
      ...prev,
      payment_schedules: prev.payment_schedules.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...changes };
        return { ...next, status: changes.status ?? autoStatus(next) };
      }),
    }));
  };

  const removeRow = (index: number) =>
    setSiteRec((prev) => ({ ...prev, payment_schedules: prev.payment_schedules.filter((_, i) => i !== index) }));

  const addRow = () => {
    const due = yearRows.length ? null : yearStart;
    setSiteRec((prev) => ({
      ...prev,
      payment_schedules: [
        ...prev.payment_schedules,
        {
          description: "",
          due_date: due || `${selectedYear}-01-01`,
          amount: 0,
          paid_amount: 0,
          status: "PENDING",
          reference_no: "",
          paid_date: "",
          schedule_year: selectedYear,
          period_no: null,
          invoice_type: "",
          invoice_id: null,
          invoice_source: null,
          invoice_no: null,
        },
      ],
    }));
  };

  /** Builds the year's rows: annual amount split evenly (the last row takes the rounding). */
  const generate = () => {
    if (!periods) return;
    const start = parseISO(yearStart);
    const step = 12 / periods;
    const each = round2(annual / periods);
    const rows: PaymentRow[] = Array.from({ length: periods }, (_, i) => {
      const due = addMonths(start, i * step);
      const amount = i === periods - 1 ? round2(annual - each * (periods - 1)) : each;
      return {
        description: periodLabel(frequency, i, due),
        due_date: format(due, "yyyy-MM-dd"),
        amount,
        paid_amount: 0,
        status: "PENDING",
        reference_no: "",
        paid_date: "",
        schedule_year: selectedYear,
        period_no: i + 1,
        invoice_type: "",
        invoice_id: null,
        invoice_source: null,
        invoice_no: null,
      };
    });
    setSiteRec((prev) => ({
      ...prev,
      payment_schedules: [...prev.payment_schedules.filter((p) => yearOf(p) !== selectedYear), ...rows],
    }));
    setConfirmReplace(false);
  };

  const requestGenerate = () => {
    if (yearRows.length > 0) setConfirmReplace(true);
    else generate();
  };

  const linkInvoice = (index: number, invoice: SiteInvoiceRecord | null) => {
    updateRow(index, {
      invoice_type: invoice ? partySide ?? "" : "",
      invoice_id: invoice?.id ?? null,
      invoice_source: invoice?.source ?? null,
      invoice_no: invoice?.invoice_no ?? null,
      ...(invoice && !site.payment_schedules[index]?.reference_no ? { reference_no: invoice.invoice_no } : {}),
    });
  };

  const addNextYear = () => {
    const next = Math.max(...allYears) + 1;
    setExtraYears((prev) => [...prev, next]);
    setSelectedYear(next);
    setStartDate("");
  };

  const canGenerate = !isReadonly && periods > 0 && annual > 0;

  return (
    <section className={`${siteCardClass} space-y-4`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <SiteSectionTitle className="mb-0">Payment Schedule</SiteSectionTitle>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            One schedule per year. {frequency === "CUSTOM" ? "Custom: add rows yourself." : `${periods} ${periods === 1 ? "payment" : "payments"} a year from the annual amount.`}
          </p>
        </div>

        {/* Year tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {allYears.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => {
                setSelectedYear(y);
                setStartDate("");
              }}
              className={`rounded-lg border px-3 py-1.5 text-sm font-semibold tabular-nums transition ${
                y === selectedYear
                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {y}
            </button>
          ))}
          {!isReadonly && (
            <button
              type="button"
              onClick={addNextYear}
              title="Start the next year's schedule"
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-emerald-300 px-2.5 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400"
            >
              <Icon icon="tabler:plus" className="h-4 w-4" />
              Year
            </button>
          )}
        </div>
      </div>

      {/* Generate bar */}
      {!isReadonly && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-emerald-100 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <div className="w-44">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {selectedYear} schedule starts on
            </label>
            <DatePicker
              value={toPickerDate(yearStart)}
              onChange={(date) => setStartDate(fromPickerDate(date))}
              className={inputClass}
            />
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            <p>
              {frequency === "CUSTOM"
                ? "Custom frequency: add rows with “Add Payment”."
                : annual > 0
                  ? `${periods} × ${money(round2(annual / periods))} (annual ${money(annual)})`
                  : "Enter the Annual Amount above to generate the schedule."}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {frequency !== "CUSTOM" && (
              <button type="button" onClick={requestGenerate} disabled={!canGenerate} className={siteAddButtonClass}>
                <Icon icon="tabler:calendar-plus" />
                Generate {selectedYear} Schedule
              </button>
            )}
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Icon icon="lucide:plus" />
              Add Payment
            </button>
          </div>
        </div>
      )}

      {/* Year totals */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: `Scheduled ${selectedYear}`, value: money(totals.scheduled), tone: "text-slate-900 dark:text-white" },
          { label: "Paid", value: money(totals.paid), tone: "text-emerald-700 dark:text-emerald-400" },
          { label: "Outstanding", value: money(outstanding), tone: outstanding > 0 ? "text-amber-700 dark:text-amber-400" : "text-slate-900 dark:text-white" },
          {
            label: "Of Annual Amount",
            value: annual > 0 ? `${Math.round((totals.scheduled / annual) * 100)}%` : "—",
            tone: "text-slate-900 dark:text-white",
          },
        ].map((t) => (
          <div key={t.label} className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/40">
            <p className="text-[11px] font-semibold text-slate-500">{t.label}</p>
            <p className={`text-base font-bold tabular-nums ${t.tone}`}>{t.value}</p>
          </div>
        ))}
      </div>

      {/* Rows */}
      <div className={siteTableWrapClass}>
        <table className="w-full min-w-[1180px] table-fixed text-left text-[13px]">
          <thead className={siteTheadClass}>
            <tr>
              <th className="w-10 p-3">#</th>
              <th className="w-[16%] p-3">Period</th>
              <th className="w-[12%] p-3">
                Due Date <span className="text-red-500">*</span>
              </th>
              <th className="w-[10%] p-3 text-right">Amount</th>
              <th className="w-[10%] p-3 text-right">Paid</th>
              <th className="w-[9%] p-3 text-right">Outstanding</th>
              <th className="w-[12%] p-3">Payment Date</th>
              <th className="w-[10%] p-3">Status</th>
              <th className="w-[10%] p-3">Reference</th>
              <th className="w-[12%] p-3">{partySide === "PURCHASE" ? "Purchase Invoice" : partySide === "SALES" ? "Sales Invoice" : "Invoice"}</th>
              {!isReadonly && <th className="w-12 p-3 text-center" />}
            </tr>
          </thead>
          <tbody>
            {yearRows.length === 0 ? (
              <tr>
                <td colSpan={isReadonly ? 10 : 11} className="p-8 text-center text-xs text-slate-400">
                  No payments scheduled for {selectedYear}.
                  {!isReadonly && frequency !== "CUSTOM" && " Use “Generate” to create them from the annual amount."}
                </td>
              </tr>
            ) : (
              yearRows.map(({ row, index }, i) => {
                const rowOutstanding = Math.max(0, (Number(row.amount) || 0) - (Number(row.paid_amount) || 0));
                const err = (field: string) => errors[`payment_schedules.${index}.${field}`];
                return (
                  <tr key={row.id ?? `new-${index}`} className="even:bg-slate-50/70 dark:even:bg-slate-900/40">
                    <td className={`${cellClass} pt-3.5 text-xs font-semibold text-slate-500`}>{i + 1}</td>
                    <td className={cellClass}>
                      <input
                        type="text"
                        value={row.description}
                        disabled={isReadonly}
                        onChange={(e) => updateRow(index, { description: e.target.value })}
                        placeholder="e.g. Q1 2027"
                        className={inputClass}
                      />
                    </td>
                    <td className={cellClass}>
                      <DatePicker
                        value={toPickerDate(row.due_date)}
                        disabled={isReadonly}
                        onChange={(date) => updateRow(index, { due_date: fromPickerDate(date) })}
                        className={inputClass}
                      />
                      {err("due_date") && <p className="mt-1 text-[11px] text-red-500">{err("due_date")}</p>}
                    </td>
                    <td className={cellClass}>
                      <NumericTextInput
                        allowDecimals
                        decimalScale={2}
                        min={0}
                        disabled={isReadonly}
                        value={row.amount ?? 0}
                        onChange={(value) => updateRow(index, { amount: Number(value) || 0 })}
                        className={`${inputClass} text-right`}
                      />
                      {err("amount") && <p className="mt-1 text-[11px] text-red-500">{err("amount")}</p>}
                    </td>
                    <td className={cellClass}>
                      <NumericTextInput
                        allowDecimals
                        decimalScale={2}
                        min={0}
                        disabled={isReadonly}
                        value={row.paid_amount ?? 0}
                        onChange={(value) => updateRow(index, { paid_amount: Number(value) || 0 })}
                        className={`${inputClass} text-right`}
                      />
                      {err("paid_amount") && <p className="mt-1 text-[11px] text-red-500">{err("paid_amount")}</p>}
                    </td>
                    <td className={`${cellClass} pt-3.5 text-right font-semibold tabular-nums`}>{money(rowOutstanding)}</td>
                    <td className={cellClass}>
                      <DatePicker
                        value={toPickerDate(row.paid_date)}
                        disabled={isReadonly}
                        onChange={(date) => updateRow(index, { paid_date: fromPickerDate(date) })}
                        className={inputClass}
                      />
                    </td>
                    <td className={cellClass}>
                      <select
                        value={row.status}
                        disabled={isReadonly}
                        onChange={(e) => updateRow(index, { status: e.target.value as PaymentStatus })}
                        className={inputClass}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={cellClass}>
                      <input
                        type="text"
                        value={row.reference_no}
                        disabled={isReadonly}
                        onChange={(e) => updateRow(index, { reference_no: e.target.value })}
                        className={inputClass}
                      />
                    </td>
                    <td className={cellClass}>
                      <div className="flex items-center gap-1.5">
                        {/* Invoice link: green once linked (like the Site link on order lines) */}
                        <button
                          type="button"
                          disabled={!partySide || !site.payment_party_id || (isReadonly && !row.invoice_id)}
                          onClick={() => {
                            if (isReadonly) return;
                            setInvoiceRowIndex(index);
                          }}
                          title={
                            !partySide || !site.payment_party_id
                              ? "Choose the customer or supplier first"
                              : row.invoice_id
                                ? `Linked to ${row.invoice_no || "invoice"}${isReadonly ? "" : " · click to change"}`
                                : `Link a posted ${partySide === "SALES" ? "sales" : "purchase"} invoice`
                          }
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 ${
                            row.invoice_id ? "text-emerald-500" : "text-slate-400"
                          }`}
                        >
                          <Icon icon={partySide === "PURCHASE" ? "tabler:receipt" : "tabler:file-invoice"} className="h-4 w-4" />
                        </button>
                        <span className={`truncate font-mono text-xs ${row.invoice_id ? "font-semibold text-emerald-800 dark:text-emerald-400" : "text-slate-400"}`}>
                          {row.invoice_id ? row.invoice_no || "Linked" : "—"}
                        </span>
                      </div>
                    </td>
                    {!isReadonly && (
                      <td className={`${cellClass} text-center`}>
                        <button
                          type="button"
                          onClick={() => removeRow(index)}
                          title="Remove payment"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
                        >
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Invoice lookup */}
      {invoiceRowIndex !== null && partySide && site.payment_party_id && (
        <SiteInvoiceLookupModal
          open
          side={partySide}
          partyId={site.payment_party_id}
          partyLabel={partyLabel}
          selectedId={site.payment_schedules[invoiceRowIndex]?.invoice_id ?? null}
          onClose={() => setInvoiceRowIndex(null)}
          onSelect={(invoice) => linkInvoice(invoiceRowIndex, invoice)}
          onClear={() => linkInvoice(invoiceRowIndex, null)}
        />
      )}

      {/* Regenerate confirmation */}
      {confirmReplace && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3 p-6">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600">
                <Icon icon="tabler:calendar-repeat" className="text-xl" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Replace the {selectedYear} schedule?</h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  The {yearRows.length} existing {selectedYear} {yearRows.length === 1 ? "row" : "rows"} (with any paid amounts and invoice links)
                  will be replaced by {periods} new {periods === 1 ? "row" : "rows"}. Other years are not touched. Nothing is saved until you press Save.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/30">
              <button
                type="button"
                onClick={() => setConfirmReplace(false)}
                className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={generate}
                className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Replace {selectedYear} schedule
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}


/* "use client";

import type { Dispatch, SetStateAction } from "react";
import type {
  SitesFormData,
  SitePaymentSchedule as PaymentRow,
  PaymentStatus,
} from "@/types/sites";
import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";

interface Props {
  site: SitesFormData;
  setSiteRec: Dispatch<SetStateAction<SitesFormData>>;
  errors: Record<string, string>;
  isReadonly?: boolean;
}

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs " +
  "outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 " +
  "disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 " +
  "dark:disabled:bg-slate-800/50";

export default function SitePaymentSchedule({
  site,
  setSiteRec,
  errors,
  isReadonly = false,
}: Props) {
  const addPayment = () => {
    const payment: PaymentRow = {
      description: "",
      due_date: "",
      amount: 0,
      paid_amount: 0,
      status: "PENDING",
      reference_no: "",
      paid_date: "",
    };

    setSiteRec((prev) => ({
      ...prev,
      payment_schedules: [...prev.payment_schedules, payment],
    }));
  };

  const updatePayment = (
    index: number,
    changes: Partial<PaymentRow>,
  ) => {
    setSiteRec((prev) => ({
      ...prev,
      payment_schedules: prev.payment_schedules.map((payment, i) =>
        i === index ? { ...payment, ...changes } : payment,
      ),
    }));
  };

  const removePayment = (index: number) => {
    setSiteRec((prev) => ({
      ...prev,
      payment_schedules: prev.payment_schedules.filter(
        (_, i) => i !== index,
      ),
    }));
  };

  const totalScheduled = site.payment_schedules.reduce(
    (sum, row) => sum + row.amount,
    0,
  );

  const totalPaid = site.payment_schedules.reduce(
    (sum, row) => sum + row.paid_amount,
    0,
  );

  const formatMoney = (amount: number) =>
    new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: site.payment_currency || "GBP",
    }).format(amount);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Icon icon="lucide:calendar-days" className="text-emerald-600" />
            Payment Schedule
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Track scheduled, partial and completed payments.
          </p>
        </div>

        {!isReadonly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addPayment}
            className="gap-1.5 text-xs"
          >
            <Icon icon="lucide:plus" />
            Add Payment
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Scheduled", value: totalScheduled },
          { label: "Paid", value: totalPaid },
          {
            label: "Outstanding",
            value: totalScheduled - totalPaid,
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/30"
          >
            <p className="text-[11px] text-slate-500">
              {metric.label}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatMoney(metric.value)}
            </p>
          </div>
        ))}
      </div>

      {site.payment_schedules.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
          No payment schedules configured.
        </div>
      )}

      {site.payment_schedules.map((payment, index) => (
        <div
          key={payment.id ?? `payment-${index}`}
          className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
        >
          <div className="mb-4 flex items-center justify-between">
            <span className="text-xs font-semibold">
              Payment {index + 1}
            </span>

            {!isReadonly && (
              <button
                type="button"
                onClick={() => removePayment(index)}
                className="text-rose-500"
                aria-label={`Remove payment ${index + 1}`}
              >
                <Icon icon="lucide:trash-2" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">
                Description
              </label>
              <input
                type="text"
                value={payment.description}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    description: e.target.value,
                  })
                }
                placeholder="e.g. Quarter 1"
                className={inputClass}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Due Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                value={payment.due_date}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    due_date: e.target.value,
                  })
                }
                className={inputClass}
              />
              {errors[`payment_schedules.${index}.due_date`] && (
                <p className="mt-1 text-[11px] text-rose-500">
                  {errors[`payment_schedules.${index}.due_date`]}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Status
              </label>
              <select
                value={payment.status}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    status: e.target.value as PaymentStatus,
                  })
                }
                className={inputClass}
              >
                <option value="PENDING">Pending</option>
                <option value="PARTIAL">Partial</option>
                <option value="PAID">Paid</option>
                <option value="OVERDUE">Overdue</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Amount
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={payment.amount}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    amount: Number(e.target.value),
                  })
                }
                className={inputClass}
              />
              {errors[`payment_schedules.${index}.amount`] && (
                <p className="mt-1 text-[11px] text-rose-500">
                  {errors[`payment_schedules.${index}.amount`]}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Paid Amount
              </label>
              <input
                type="number"
                min={0}
                max={payment.amount}
                step="0.01"
                value={payment.paid_amount}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    paid_amount: Number(e.target.value),
                  })
                }
                className={inputClass}
              />
              {errors[`payment_schedules.${index}.paid_amount`] && (
                <p className="mt-1 text-[11px] text-rose-500">
                  {errors[`payment_schedules.${index}.paid_amount`]}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Payment Date
              </label>
              <input
                type="date"
                value={payment.paid_date}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    paid_date: e.target.value,
                  })
                }
                className={inputClass}
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium">
                Payment Reference
              </label>
              <input
                type="text"
                value={payment.reference_no}
                disabled={isReadonly}
                onChange={(e) =>
                  updatePayment(index, {
                    reference_no: e.target.value,
                  })
                }
                className={inputClass}
                placeholder="Transaction reference"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Outstanding
              </label>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-800">
                {formatMoney(payment.amount - payment.paid_amount)}
              </div>
            </div>
          </div>
        </div>
      ))}
    </section>
  );
} */
