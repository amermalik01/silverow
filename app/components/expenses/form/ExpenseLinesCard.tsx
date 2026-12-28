// app/components/expenses/form/ExpenseLinesCard.tsx

"use client";

import { Icon } from "@iconify/react";

import { cardClass, primaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import { formatMoney, formatRate, roundMoney } from "@/lib/hr/expense-policy";
import type { ExpenseCategory } from "@/types/hr/expense";

import type { DraftLine, PricedDraftLine } from "./claimDraft";
import ExpenseLineRow, { LINE_GRID } from "./ExpenseLineRow";

export default function ExpenseLinesCard({
  lines,
  categories,
  currency,
  busy,
  onAdd,
  onChange,
  onRemove,
  onReceipts,
}: {
  lines: PricedDraftLine[];
  categories: ExpenseCategory[];
  currency: string;
  busy: boolean;
  onAdd: (category: ExpenseCategory | undefined) => void;
  onChange: (id: string, patch: Partial<DraftLine>) => void;
  onRemove: (id: string) => void;
  onReceipts: (id: string, files: File[]) => void;
}) {
  const mileage = categories.find((c) => c.kind === "mileage" && c.status === "active");
  const total = (key: "netAmount" | "vatAmount" | "total") =>
    formatMoney(roundMoney(lines.reduce((sum, l) => sum + l[key], 0)), currency);

  return (
    <section id="claim-lines" className={`${cardClass} min-w-0 scroll-mt-24`}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            Expense lines
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
              {lines.length}
            </span>
          </h2>
          <p className="text-xs text-slate-500">
            One line per receipt.
            {mileage && ` Mileage is worked out at ${formatRate(mileage.mileage_rate ?? 0, currency)} a mile.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mileage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAdd(mileage)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-4 text-sm font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-50 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300"
            >
              <Icon icon="tabler:car" className="text-base" />
              Add mileage
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onAdd(categories.find((c) => c.kind === "standard" && c.status === "active"))}
            className={primaryButtonClass}
          >
            <Icon icon="tabler:plus" className="text-base" />
            Add line
          </button>
        </div>
      </div>

      <div
        className={`hidden border-y border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 ${LINE_GRID}`}
      >
        <span>#</span>
        <span>Date</span>
        <span>Category</span>
        <span>Merchant / details</span>
        <span className="text-right">Net</span>
        <span className="text-right">VAT</span>
        <span className="text-right">Total</span>
        <span>Receipt</span>
      </div>

      {lines.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-slate-500">Add a line for each thing you paid for.</p>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 min-[85rem]:border-t-0 dark:divide-slate-800 dark:border-slate-800">
          {lines.map((line, i) => (
            <ExpenseLineRow
              key={line.id}
              line={line}
              index={i}
              categories={categories}
              currency={currency}
              busy={busy}
              onChange={(patch) => onChange(line.id, patch)}
              onRemove={() => onRemove(line.id)}
              onReceipts={(files) => onReceipts(line.id, files)}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-b-xl border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900/50">
        <span className="font-bold text-slate-900 dark:text-slate-100">Lines total</span>
        <span className="flex flex-wrap gap-x-6 tabular-nums text-slate-700 dark:text-slate-300">
          <span>Net {total("netAmount")}</span>
          <span>VAT {total("vatAmount")}</span>
          <span className="font-bold text-emerald-800 dark:text-emerald-300">Total {total("total")}</span>
        </span>
      </div>
    </section>
  );
}
