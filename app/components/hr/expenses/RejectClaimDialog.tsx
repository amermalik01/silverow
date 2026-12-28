// app/components/hr/expenses/RejectClaimDialog.tsx

"use client";

import { useState } from "react";

import { inputClass, secondaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { ExpenseClaim } from "@/types/hr/expense";

export default function RejectClaimDialog({
  claim,
  onClose,
  onReject,
}: {
  claim: ExpenseClaim;
  onClose: () => void;
  /** True when it was saved. */
  onReject: (note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    if (await onReject(note)) onClose();
    else setSaving(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Reject {claim.claim_no}?</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          {claim.employee_name} · {claim.title} · {formatMoney(claim.total, claim.currency)}. They can change the claim and send it again.
        </DialogDescription>
        <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
          Why is it rejected? *
          <textarea
            autoFocus
            value={note}
            rows={3}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. The receipt for the taxi is missing"
            className={`${inputClass} h-auto py-2`}
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className={secondaryButtonClass}>
            Go back
          </button>
          <button
            type="button"
            disabled={saving || !note.trim()}
            onClick={() => void submit()}
            className="inline-flex h-10 items-center rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "Rejecting…" : "Reject claim"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
