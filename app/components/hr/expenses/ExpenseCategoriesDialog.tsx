// app/components/hr/expenses/ExpenseCategoriesDialog.tsx
// The kinds of spending people can claim, with their limits. A category is switched off, never deleted.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { COLOR_STYLES, inputClass, primaryButtonClass, secondaryButtonClass, selectClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatRate, limitText } from "@/lib/hr/expense-policy";
import type { ExpenseCategory, LimitPeriod } from "@/types/hr/expense";
import { LEAVE_COLORS } from "@/types/hr/leave";

type Draft = Omit<ExpenseCategory, "id" | "mileage_rate" | "limit_amount"> & {
  id: string | null;
  mileage_rate: string;
  limit_amount: string;
};

const EMPTY: Draft = {
  id: null,
  name: "",
  color: "teal",
  kind: "standard",
  mileage_rate: "",
  limit_amount: "",
  limit_period: "day",
  status: "active",
};

const toDraft = (c: ExpenseCategory): Draft => ({
  ...c,
  mileage_rate: c.mileage_rate === null ? "" : String(c.mileage_rate),
  limit_amount: c.limit_amount === null ? "" : String(c.limit_amount),
});

const numeric = (value: string) => value.replace(/[^\d.]/g, "");

export default function ExpenseCategoriesDialog({
  categories,
  currency,
  onClose,
  onChanged,
}: {
  categories: ExpenseCategory[];
  currency: string;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (next: Draft) => {
    setSaving(true);
    try {
      await sendJson(next.id ? `/api/hr/expenses/categories/${next.id}` : "/api/hr/expenses/categories", next.id ? "PUT" : "POST", {
        name: next.name,
        color: next.color,
        kind: next.kind,
        mileage_rate: next.kind === "mileage" && next.mileage_rate ? Number(next.mileage_rate) : null,
        limit_amount: next.kind === "standard" && next.limit_amount ? Number(next.limit_amount) : null,
        limit_period: next.limit_period,
        status: next.status,
      });
      await onChanged();
      setDraft(null);
      toast.success(next.id ? "Category saved" : "Category added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the category");
    } finally {
      setSaving(false);
    }
  };

  const form = draft && (
    <CategoryForm draft={draft} currency={currency} saving={saving} onChange={setDraft} onCancel={() => setDraft(null)} onSave={() => void save(draft)} />
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Expense categories</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          What people can claim for. Going over a limit doesn&apos;t stop a claim; the approver sees it marked.
        </DialogDescription>
        <div className="space-y-2">
          {categories.map((c) =>
            draft?.id === c.id ? (
              <div key={c.id}>{form}</div>
            ) : (
              <div key={c.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700">
                <span className={`h-3 w-3 shrink-0 rounded-full ${COLOR_STYLES[c.color].dot}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {c.name}
                    {c.status === "inactive" && <span className="ml-2 text-xs font-medium text-slate-500">Switched off</span>}
                  </div>
                  <div className="text-xs text-slate-500">
                    {c.kind === "mileage" ? `${formatRate(c.mileage_rate ?? 0, currency)} a mile` : limitText(c, currency)}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Edit ${c.name}`}
                  onClick={() => setDraft(toDraft(c))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Icon icon="tabler:pencil" className="text-lg" />
                </button>
              </div>
            ),
          )}
          {draft?.id === null ? (
            form
          ) : (
            <button
              type="button"
              onClick={() => setDraft(EMPTY)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 py-2.5 text-sm font-semibold text-emerald-800 hover:border-emerald-500 hover:bg-emerald-50/50 dark:border-slate-700 dark:text-emerald-400"
            >
              <Icon icon="tabler:plus" />
              Add a category
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CategoryForm({
  draft,
  currency,
  saving,
  onChange,
  onCancel,
  onSave,
}: {
  draft: Draft;
  currency: string;
  saving: boolean;
  onChange: (draft: Draft) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const label = "space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400";

  return (
    <div className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50/40 p-3 dark:border-emerald-800 dark:bg-emerald-950/20">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={label}>
          Name
          <input autoFocus value={draft.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} className={inputClass} />
        </label>
        <label className={label}>
          Paid back as
          <select value={draft.kind} onChange={(e) => set({ kind: e.target.value === "mileage" ? "mileage" : "standard" })} className={selectClass}>
            <option value="standard">The amount spent</option>
            <option value="mileage">Miles × a rate</option>
          </select>
        </label>
        {draft.kind === "mileage" ? (
          <label className={label}>
            Rate a mile ({currency})
            <input inputMode="decimal" value={draft.mileage_rate} onChange={(e) => set({ mileage_rate: numeric(e.target.value) })} placeholder="0.45" className={inputClass} />
          </label>
        ) : (
          <>
            <label className={label}>
              Limit ({currency})
              <input inputMode="decimal" value={draft.limit_amount} onChange={(e) => set({ limit_amount: numeric(e.target.value) })} placeholder="No limit" className={inputClass} />
            </label>
            <label className={label}>
              For each
              <select value={draft.limit_period} onChange={(e) => set({ limit_period: e.target.value as LimitPeriod })} className={selectClass}>
                <option value="day">Day</option>
                <option value="night">Night</option>
                <option value="month">Month</option>
              </select>
            </label>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-1.5">
          {LEAVE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={COLOR_STYLES[c].label}
              aria-pressed={draft.color === c}
              onClick={() => set({ color: c })}
              className={`h-6 w-6 rounded-full ${COLOR_STYLES[c].dot} ${draft.color === c ? "ring-2 ring-slate-900 ring-offset-2 dark:ring-white" : ""}`}
            />
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={draft.status === "active"}
            onChange={(e) => set({ status: e.target.checked ? "active" : "inactive" })}
            className="h-4 w-4 accent-emerald-700"
          />
          People can use it
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" disabled={saving} onClick={onCancel} className={`${secondaryButtonClass} h-9`}>
          Cancel
        </button>
        <button type="button" disabled={saving} onClick={onSave} className={`${primaryButtonClass} h-9`}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
