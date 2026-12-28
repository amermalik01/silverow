// app/components/hr/expenses/ExpensePolicyDialog.tsx

"use client";

import { useState } from "react";
import { toast } from "sonner";

import { inputClass, primaryButtonClass, secondaryButtonClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { ExpenseSettings } from "@/types/hr/expense";

export default function ExpensePolicyDialog({
  settings,
  currency,
  onClose,
  onSaved,
}: {
  settings: ExpenseSettings;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [receiptOver, setReceiptOver] = useState(String(settings.receipt_over));
  const [notes, setNotes] = useState(settings.policy_notes ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await sendJson("/api/hr/expenses/settings", "PUT", { receipt_over: Number(receiptOver || 0), policy_notes: notes });
      toast.success("Expense policy saved");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the expense policy");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Expense policy</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          Everyone sees this next to their claims. Spending limits are set for each category, under Categories.
        </DialogDescription>
        <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
          A receipt is needed for lines over ({currency})
          <input
            inputMode="decimal"
            value={receiptOver}
            onChange={(e) => setReceiptOver(e.target.value.replace(/[^\d.]/g, ""))}
            className={`${inputClass} max-w-40`}
          />
          <span className="block font-normal text-slate-500">0 means every line needs one. Mileage never does.</span>
        </label>
        <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
          Policy notes
          <textarea
            value={notes}
            rows={6}
            maxLength={3000}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Book trains at least a week ahead. Send claims within 30 days."
            className={`${inputClass} h-auto py-2`}
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" disabled={saving} onClick={() => void save()} className={primaryButtonClass}>
            {saving ? "Saving…" : "Save policy"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
