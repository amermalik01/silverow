// app/components/setup/finance/RebateSetupCard.tsx
// Global Finance Setup › Rebates: optional accrual at invoice posting and the four rebate G/L accounts.
//   Customer rebate: Dr Rebate expense, Cr Rebates payable (cleared by the settlement credit note)
//   Supplier rebate: Dr Rebates receivable, Cr Purchase rebate income (cleared by the settlement debit note)

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";

type Key = "sales_rebate_expense_account_id" | "sales_rebate_payable_account_id" | "purchase_rebate_receivable_account_id" | "purchase_rebate_income_account_id";

const FIELDS: { key: Key; label: string; hint: string; side: "Customer" | "Supplier" }[] = [
  { key: "sales_rebate_expense_account_id", label: "Rebate Expense", hint: "Cost of customer rebates", side: "Customer" },
  { key: "sales_rebate_payable_account_id", label: "Rebates Payable", hint: "Customer rebates owed, until settled", side: "Customer" },
  { key: "purchase_rebate_receivable_account_id", label: "Rebates Receivable", hint: "Supplier rebates due to you, until claimed", side: "Supplier" },
  { key: "purchase_rebate_income_account_id", label: "Purchase Rebate Income", hint: "Income from supplier rebates", side: "Supplier" },
];

type Account = { id: string; code: string; name: string };

export default function RebateSetupCard() {
  const [accrue, setAccrue] = useState(false);
  const [values, setValues] = useState<Record<Key, Account | null>>({
    sales_rebate_expense_account_id: null,
    sales_rebate_payable_account_id: null,
    purchase_rebate_receivable_account_id: null,
    purchase_rebate_income_account_id: null,
  });
  const [picker, setPicker] = useState<Key | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const apply = (data: { setup: Record<string, unknown>; accounts: Account[] }) => {
    const byId = new Map(data.accounts.map((a) => [a.id, a]));
    setAccrue(data.setup.accrue_at_posting === true);
    setValues(
      Object.fromEntries(FIELDS.map((f) => [f.key, byId.get(String(data.setup[f.key] ?? "")) ?? null])) as Record<Key, Account | null>,
    );
  };

  useEffect(() => {
    fetch("/api/setup/finance/rebate-setup", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.data && apply(j.data))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { accrue_at_posting: accrue };
      FIELDS.forEach((f) => (body[f.key] = values[f.key]?.id ?? null));
      const res = await fetch("/api/setup/finance/rebate-setup", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Could not save the rebate setup.");
      apply(j.data);
      toast.success("Rebate setup saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the rebate setup.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-emerald-50/50 px-5 py-3 dark:border-slate-800 dark:bg-emerald-950/20">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600/15 text-emerald-800 dark:text-emerald-400">
            <Icon icon="tabler:discount-check" className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Rebates</h3>
            <p className="text-[11px] text-slate-500">G/L accounts used when rebates are accrued and settled.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || loading}
          className="inline-flex h-9 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
        >
          <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={`h-4 w-4 ${saving ? "animate-spin" : ""}`} />
          Save
        </button>
      </div>

      <div className="space-y-4 p-5">
        <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <input type="checkbox" checked={accrue} onChange={(e) => setAccrue(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-700" disabled={loading} />
          <span>
            <span className="block text-sm font-semibold text-slate-900 dark:text-white">Post rebates at invoice posting (accrual)</span>
            <span className="block text-xs text-slate-500">
              Each posted invoice also books the rebate: customer Dr Rebate expense / Cr Rebates payable, supplier Dr Rebates receivable / Cr Purchase rebate
              income. Settling clears the payable / receivable. Off: the settlement credit / debit note posts straight to the expense / income account.
            </span>
          </span>
        </label>

        <div className="grid gap-4 md:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {f.side}: {f.label} {(accrue || f.key.endsWith("expense_account_id") || f.key.endsWith("income_account_id")) && <span className="text-rose-500">*</span>}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPicker(f.key)}
                  disabled={loading}
                  className="flex h-10 flex-1 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-950"
                >
                  <span className={`truncate ${values[f.key] ? "text-slate-900 dark:text-white" : "text-slate-400"}`}>
                    {values[f.key] ? `${values[f.key]!.code} – ${values[f.key]!.name}` : "Select account"}
                  </span>
                  <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
                {values[f.key] && (
                  <button
                    type="button"
                    onClick={() => setValues((v) => ({ ...v, [f.key]: null }))}
                    className="rounded-lg px-2 text-slate-400 hover:text-rose-600"
                    title="Clear"
                    aria-label="Clear"
                  >
                    <Icon icon="tabler:x" className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{f.hint}</p>
            </div>
          ))}
        </div>
      </div>

      {picker && (
        <GLAccountLookupModal
          open
          onClose={() => setPicker(null)}
          onSelect={(a: GLAccountLookupRecord) => {
            setValues((v) => ({ ...v, [picker]: { id: a.id, code: a.code, name: a.name } }));
            setPicker(null);
          }}
        />
      )}
    </section>
  );
}
