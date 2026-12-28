// app/components/hr/expenses/PaymentDialog.tsx
// Record that claims were paid back. The money itself is sent from the bank or with payroll.

"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";

import { PAY_BY_LABEL } from "@/app/components/expenses/expenseUi";
import { inputClass, primaryButtonClass, secondaryButtonClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { ExpenseClaim } from "@/types/hr/expense";

export default function PaymentDialog({
  claims,
  onClose,
  onPaid,
}: {
  claims: ExpenseClaim[];
  onClose: () => void;
  onPaid: (claims: ExpenseClaim[]) => void;
}) {
  const [paidOn, setPaidOn] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const total = claims.reduce((sum, c) => sum + c.total, 0);

  const submit = async () => {
    setSaving(true);
    try {
      await sendJson("/api/hr/expenses/payments", "POST", {
        action: "pay",
        claim_ids: claims.map((c) => c.id),
        paid_on: paidOn,
        reference,
      });
      onPaid(claims);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record the payment");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Mark {claims.length === 1 ? claims[0].claim_no : `${claims.length} claims`} as paid
        </DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          This records the payment. It doesn&apos;t send any money, so pay from your bank or payroll first.
        </DialogDescription>

        <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
          {claims.map((c) => (
            <li key={c.id} className="flex justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block font-medium text-slate-900 dark:text-slate-100">{c.employee_name}</span>
                <span className="block text-xs text-slate-500">
                  {c.claim_no} · {PAY_BY_LABEL[c.pay_by]}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{formatMoney(c.total, c.currency)}</span>
            </li>
          ))}
        </ul>
        <p className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100">
          <span>Total</span>
          <span className="tabular-nums">{formatMoney(total, claims[0].currency)}</span>
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            Paid on
            <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
          </label>
          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            Payment reference
            <input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className={inputClass} />
          </label>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className={secondaryButtonClass}>
            Go back
          </button>
          <button type="button" disabled={saving || !paidOn} onClick={() => void submit()} className={primaryButtonClass}>
            {saving ? "Saving…" : "Mark as paid"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
