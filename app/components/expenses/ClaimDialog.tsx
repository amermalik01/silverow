// app/components/expenses/ClaimDialog.tsx
// Everything about one claim: what was spent, the receipts, and what happened to it.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";

import { fetchData } from "@/app/components/hr/leaves/leaveUi";
import { fileIcon, formatSize } from "@/app/components/shared/AttachmentLinks";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatMoney, formatRate } from "@/lib/hr/expense-policy";
import type { ExpenseClaimDetail, ExpenseLine, ExpenseReceipt } from "@/types/hr/expense";

import { CategoryChip, ClaimStatusBadge } from "./ClaimBadges";
import { PAY_BY_LABEL, receiptUrl } from "./expenseUi";

const day = (iso: string) => format(parseISO(iso), "d MMM yyyy");

function lineDetail(line: ExpenseLine, currency: string): string {
  return [
    line.details,
    line.nights ? `${line.nights} ${line.nights === 1 ? "night" : "nights"}` : null,
    line.miles ? `${line.miles} miles at ${formatRate(line.mileage_rate ?? 0, currency)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function ReceiptLink({ receipt }: { receipt: ExpenseReceipt }) {
  return (
    <a
      href={receiptUrl(receipt.id)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1 text-xs font-medium text-emerald-800 hover:underline dark:text-emerald-300"
    >
      <Icon icon={fileIcon(receipt.mime_type)} className="shrink-0 text-sm" />
      <span className="truncate">{receipt.file_name}</span>
      <span className="shrink-0 font-normal text-slate-500">{formatSize(receipt.file_size)}</span>
    </a>
  );
}

export default function ClaimDialog({
  url,
  onClose,
  actions,
}: {
  /** Where the claim is loaded from: HR's or my own. */
  url: string;
  onClose: () => void;
  actions?: (claim: ExpenseClaimDetail) => ReactNode;
}) {
  const { data: claim, error } = useSWR<ExpenseClaimDetail, Error>(url, fetchData<ExpenseClaimDetail>);

  const facts: [string, string | null][] = claim
    ? [
        ["Employee", [claim.employee_name, claim.department_name].filter(Boolean).join(" · ")],
        ["Project / cost centre", claim.reference],
        ["Pay back by", PAY_BY_LABEL[claim.pay_by]],
        ["Sent", claim.submitted_at && day(claim.submitted_at)],
        [
          claim.status === "rejected" ? "Rejected" : "Approved",
          claim.decided_at && [day(claim.decided_at), claim.decided_by_name && `by ${claim.decided_by_name}`].filter(Boolean).join(" "),
        ],
        [
          "Paid",
          claim.paid_on &&
            [day(claim.paid_on), claim.paid_by_name && `by ${claim.paid_by_name}`, claim.payment_reference && `(${claim.payment_reference})`]
              .filter(Boolean)
              .join(" "),
        ],
      ]
    : [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl gap-4 overflow-y-auto">
        <div className="pr-8">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            {claim?.title ?? "Expense claim"}
            {claim && <ClaimStatusBadge status={claim.status} />}
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-500">{claim?.claim_no ?? "Loading the claim"}</DialogDescription>
        </div>

        {error ? (
          <p className="text-sm text-rose-600">{error.message}</p>
        ) : !claim ? (
          <div className="h-56 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {facts
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3 border-b border-slate-100 pb-1.5 dark:border-slate-800">
                    <dt className="shrink-0 text-slate-500">{label}</dt>
                    <dd className="text-right font-medium text-slate-900 dark:text-slate-100">{value}</dd>
                  </div>
                ))}
            </dl>

            {claim.purpose && <p className="whitespace-pre-line text-sm text-slate-700 dark:text-slate-300">{claim.purpose}</p>}
            {claim.decision_note && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm italic text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                “{claim.decision_note}”
              </p>
            )}

            {claim.lines.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No expense lines yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {claim.lines.map((line) => (
                  <li key={line.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{line.merchant}</span>
                        <CategoryChip name={line.category_name} color={line.category_color} />
                      </div>
                      <p className="text-xs text-slate-500">
                        {[day(line.expense_date), lineDetail(line, claim.currency)].filter(Boolean).join(" · ")}
                      </p>
                      {claim.receipts
                        .filter((r) => r.line_id === line.id)
                        .map((r) => (
                          <div key={r.id}>
                            <ReceiptLink receipt={r} />
                          </div>
                        ))}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{formatMoney(line.total, claim.currency)}</div>
                      {line.vat > 0 && <div className="text-xs text-slate-500">incl. {formatMoney(line.vat, claim.currency)} VAT</div>}
                      {line.over_limit && <div className="text-xs font-semibold text-orange-700 dark:text-orange-400">{line.over_limit}</div>}
                    </div>
                  </li>
                ))}
                <li className="flex justify-between bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900 dark:bg-slate-900/60 dark:text-slate-100">
                  <span>Total</span>
                  <span className="tabular-nums">{formatMoney(claim.total, claim.currency)}</span>
                </li>
              </ul>
            )}

            {actions && <div className="flex flex-wrap justify-end gap-2">{actions(claim)}</div>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
