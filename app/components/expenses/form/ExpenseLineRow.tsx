// app/components/expenses/form/ExpenseLineRow.tsx
// One expense line: a table row on wide screens, a small card on narrow ones.

"use client";

import { useRef, type ReactNode } from "react";
import { Icon } from "@iconify/react";

import { COLOR_STYLES, inputClass, selectClass } from "@/app/components/hr/leaves/leaveUi";
import { formatMoney, formatRate } from "@/lib/hr/expense-policy";
import type { ExpenseCategory } from "@/types/hr/expense";

import { today, type DraftLine, type PricedDraftLine } from "./claimDraft";
import { RECEIPT_TYPES, usableReceipts } from "./ReceiptsCard";

export const LINE_GRID =
  "min-[85rem]:grid min-[85rem]:grid-cols-[24px_140px_176px_minmax(0,1fr)_92px_84px_104px_112px_32px] min-[85rem]:gap-2.5";

const compact = "h-9 px-2.5";

/** The column's name, for narrow screens where there is no header row. */
function Cell({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <span className="mb-1 block text-xs font-medium text-slate-500 min-[85rem]:hidden">{label}</span>
      {children}
    </div>
  );
}

const RECEIPT_STATE = {
  attached: { icon: "tabler:check", className: "text-emerald-700 dark:text-emerald-400" },
  missing: { icon: "tabler:alert-circle", className: "font-semibold text-rose-700 dark:text-rose-400" },
  not_needed: { icon: "tabler:paperclip", className: "text-slate-500" },
} as const;

export default function ExpenseLineRow({
  line,
  index,
  categories,
  currency,
  busy,
  onChange,
  onRemove,
  onReceipts,
}: {
  line: PricedDraftLine;
  index: number;
  categories: ExpenseCategory[];
  currency: string;
  busy: boolean;
  onChange: (patch: Partial<DraftLine>) => void;
  onRemove: () => void;
  onReceipts: (files: File[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const mileage = line.category?.kind === "mileage";
  const nights = line.category?.limit_period === "night" && line.category.limit_amount !== null && !mileage;
  const state = RECEIPT_STATE[line.receipt];
  const at = `line ${index + 1}`;

  return (
    <li className={`relative grid grid-cols-2 items-start gap-3 px-4 py-3 sm:grid-cols-4 ${LINE_GRID}`}>
      <span className="col-span-2 text-sm font-semibold text-slate-500 sm:col-span-4 min-[85rem]:col-span-1 min-[85rem]:pt-2 min-[85rem]:font-normal">
        <span className="min-[85rem]:hidden">Line </span>
        {index + 1}
      </span>

      <Cell label="Date">
        <input
          type="date"
          aria-label={`Date, ${at}`}
          value={line.expense_date}
          max={today()}
          onChange={(e) => onChange({ expense_date: e.target.value })}
          className={`${inputClass} ${compact}`}
        />
      </Cell>

      <Cell label="Category">
        <div className="relative">
          {line.category && (
            <span className={`pointer-events-none absolute left-2.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full ${COLOR_STYLES[line.category.color].dot}`} />
          )}
          <select
            aria-label={`Category, ${at}`}
            value={line.category_id}
            onChange={(e) => onChange({ category_id: e.target.value })}
            className={`${selectClass} h-9 truncate pl-6`}
          >
            <option value="">Choose</option>
            {categories
              .filter((c) => c.status === "active" || c.id === line.category_id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>
      </Cell>

      <Cell label={mileage ? "Vehicle / journey" : "Merchant / details"} className="col-span-2 space-y-1.5 min-[85rem]:col-span-1">
        <input
          aria-label={`${mileage ? "Vehicle" : "Merchant"}, ${at}`}
          value={line.merchant}
          maxLength={120}
          onChange={(e) => onChange({ merchant: e.target.value })}
          placeholder={mileage ? "Own car" : "Who was paid?"}
          className={`${inputClass} ${compact}`}
        />
        <div className="flex gap-1.5">
          <input
            aria-label={`Details, ${at}`}
            value={line.details}
            maxLength={300}
            onChange={(e) => onChange({ details: e.target.value })}
            placeholder={mileage ? "From where to where" : "Details (optional)"}
            className={`${inputClass} h-8 min-w-0 flex-1 px-2.5 text-xs`}
          />
          {(mileage || nights) && (
            <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-slate-600 dark:text-slate-400">
              <input
                aria-label={`${mileage ? "Miles" : "Nights"}, ${at}`}
                inputMode="decimal"
                value={mileage ? line.miles : line.nights}
                onChange={(e) => {
                  const value = e.target.value.replace(mileage ? /[^\d.]/g : /\D/g, "");
                  onChange(mileage ? { miles: value } : { nights: value });
                }}
                className={`${inputClass} h-8 w-14 px-2 text-right text-xs`}
              />
              {mileage ? `mi × ${formatRate(line.category?.mileage_rate ?? 0, currency)}` : "nights"}
            </label>
          )}
        </div>
      </Cell>

      {(["net", "vat"] as const).map((field) => (
        <Cell key={field} label={field === "net" ? "Net" : "VAT"}>
          <input
            aria-label={`${field === "net" ? "Net" : "VAT"}, ${at}`}
            inputMode="decimal"
            disabled={mileage}
            value={mileage ? (field === "net" ? line.netAmount : 0).toFixed(2) : line[field]}
            onChange={(e) => onChange({ [field]: e.target.value.replace(/[^\d.]/g, "") })}
            placeholder="0.00"
            className={`${inputClass} ${compact} text-right tabular-nums`}
          />
        </Cell>
      ))}

      <Cell label="Total" className="min-[85rem]:pt-2 min-[85rem]:text-right">
        <div className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{formatMoney(line.total, currency)}</div>
        {line.overLimit && <div className="text-xs font-semibold text-orange-700 dark:text-orange-400">{line.overLimit}</div>}
      </Cell>

      <Cell label="Receipt" className="min-[85rem]:pt-1.5">
        {mileage ? (
          <span className="text-xs text-slate-500">Not needed</span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            aria-label={`Add a receipt, ${at}`}
            className={`inline-flex items-center gap-1 rounded py-1 text-xs hover:underline ${state.className}`}
          >
            <Icon icon={state.icon} className="shrink-0 text-sm" />
            {line.receipt === "attached" ? (line.receipts > 1 ? `${line.receipts} attached` : "Attached") : line.receipt === "missing" ? "Missing" : "Add"}
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          multiple
          accept={RECEIPT_TYPES.join(",")}
          className="hidden"
          onChange={(e) => {
            onReceipts(usableReceipts(e.target.files));
            e.target.value = "";
          }}
        />
      </Cell>

      <button
        type="button"
        disabled={busy}
        onClick={onRemove}
        aria-label={`Take ${at} off`}
        className="absolute right-3 top-2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 min-[85rem]:static dark:hover:bg-rose-950/40"
      >
        <Icon icon="tabler:trash" className="text-lg" />
      </button>
    </li>
  );
}
