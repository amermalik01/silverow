// app/components/expenses/form/ReceiptsCard.tsx
// Receipts already on the claim and ones about to be uploaded, each matched to an expense line.

"use client";

import { useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { cardClass, selectClass } from "@/app/components/hr/leaves/leaveUi";
import { fileIcon, formatSize } from "@/app/components/shared/AttachmentLinks";
import { MAX_RECEIPT_MB, formatMoney } from "@/lib/hr/expense-policy";
import type { ExpenseReceipt } from "@/types/hr/expense";

import { receiptUrl } from "../expenseUi";
import type { NewReceipt, PricedDraftLine } from "./claimDraft";

export const RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png"];

/** The files that can be used; says why about the others. */
export function usableReceipts(files: FileList | null): File[] {
  return Array.from(files ?? []).filter((file) => {
    if (!RECEIPT_TYPES.includes(file.type)) toast.error(`${file.name} isn't a PDF, JPG or PNG.`);
    else if (file.size > MAX_RECEIPT_MB * 1024 * 1024) toast.error(`${file.name} is larger than ${MAX_RECEIPT_MB} MB.`);
    else return true;
    return false;
  });
}

const lineLabel = (line: PricedDraftLine, index: number) => `Line ${index + 1}${line.merchant ? ` · ${line.merchant}` : ""}`;

export default function ReceiptsCard({
  lines,
  saved,
  added,
  receiptOver,
  currency,
  busy,
  onAdd,
  onMatch,
  onDrop,
  onRemoveSaved,
}: {
  lines: PricedDraftLine[];
  saved: ExpenseReceipt[];
  added: NewReceipt[];
  receiptOver: number;
  currency: string;
  busy: boolean;
  onAdd: (files: File[]) => void;
  onMatch: (key: string, lineId: string) => void;
  /** Take a file off before it was uploaded. */
  onDrop: (key: string) => void;
  onRemoveSaved: (receipt: ExpenseReceipt) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const row = "flex items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700";
  const removeButton =
    "flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800";

  return (
    <section id="claim-receipts" className={`${cardClass} min-w-0 scroll-mt-24 p-4`}>
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Receipts</h2>
      <p className="text-xs text-slate-500">
        {receiptOver > 0 ? `Required for every line over ${formatMoney(receiptOver, currency)}.` : "Required for every line."} Mileage
        doesn&apos;t need one.
      </p>

      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onAdd(usableReceipts(e.dataTransfer.files));
        }}
        className={`mt-4 flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-7 text-center transition disabled:opacity-50 ${
          dragging ? "border-emerald-600 bg-emerald-100/70 dark:bg-emerald-950/50" : "border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/20"
        }`}
      >
        <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
          <Icon icon="tabler:upload" className="text-xl" />
        </span>
        <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300">Drop receipts here or browse</span>
        <span className="text-xs text-slate-500">PDF, JPG or PNG · up to {MAX_RECEIPT_MB} MB each</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={RECEIPT_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          onAdd(usableReceipts(e.target.files));
          e.target.value = "";
        }}
      />

      <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
        {saved.map((receipt) => {
          const index = lines.findIndex((l) => l.id === receipt.line_id);
          return (
            <li key={receipt.id} className={row}>
              <Icon icon={fileIcon(receipt.mime_type)} className="shrink-0 text-2xl text-emerald-700" />
              <div className="min-w-0 flex-1">
                <a href={receiptUrl(receipt.id)} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-semibold text-slate-900 hover:underline dark:text-slate-100">
                  {receipt.file_name}
                </a>
                <span className="text-xs text-slate-500">
                  {[formatSize(receipt.file_size), index >= 0 ? `line ${index + 1}` : "line removed"].filter(Boolean).join(" · ")}
                </span>
              </div>
              <button type="button" disabled={busy} aria-label={`Take ${receipt.file_name} off`} onClick={() => onRemoveSaved(receipt)} className={removeButton}>
                <Icon icon="tabler:x" />
              </button>
            </li>
          );
        })}
        {added.map((receipt) => (
          <li key={receipt.key} className={row}>
            <Icon icon={fileIcon(receipt.file.type)} className="shrink-0 text-2xl text-slate-500" />
            <div className="min-w-0 flex-1 space-y-1">
              <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{receipt.file.name}</span>
              <select
                aria-label={`Line for ${receipt.file.name}`}
                value={receipt.line_id}
                disabled={busy}
                onChange={(e) => onMatch(receipt.key, e.target.value)}
                className={`${selectClass} h-8 text-xs ${receipt.line_id ? "" : "border-amber-500"}`}
              >
                <option value="">Which line is it for?</option>
                {lines.map((l, i) => (
                  <option key={l.id} value={l.id}>
                    {lineLabel(l, i)}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" disabled={busy} aria-label={`Take ${receipt.file.name} off`} onClick={() => onDrop(receipt.key)} className={removeButton}>
              <Icon icon="tabler:x" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
