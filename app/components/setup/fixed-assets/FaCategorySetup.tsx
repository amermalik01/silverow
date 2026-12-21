// app/components/setup/fixed-assets/FaCategorySetup.tsx
// Setup › Fixed Assets › Categories: depreciation defaults and the G/L accounts used for posting.

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import {
  ConfirmModal,
  FaSelect,
  Field,
  btnPrimary,
  btnSecondary,
  categoryIcon,
  faFetch,
  inputClass,
} from "@/app/components/fixed-assets/faUi";
import type { FaCategory, FaDepreciationMethod } from "@/types/fixed-asset";
import { FA_METHOD_LABELS } from "@/types/fixed-asset";

type AccountKey = "asset_account_id" | "accum_depr_account_id" | "depr_expense_account_id" | "disposal_gain_account_id" | "disposal_loss_account_id";

const ACCOUNTS: { key: AccountKey; label: string; hint: string }[] = [
  { key: "asset_account_id", label: "Asset Cost Account", hint: "Balance sheet account holding the asset cost" },
  { key: "accum_depr_account_id", label: "Accumulated Depreciation", hint: "Credited by depreciation runs" },
  { key: "depr_expense_account_id", label: "Depreciation Expense", hint: "Debited by depreciation runs" },
  { key: "disposal_gain_account_id", label: "Gain on Disposal", hint: "Credited when sold above book value" },
  { key: "disposal_loss_account_id", label: "Loss on Disposal", hint: "Debited when disposed below book value" },
];

type Draft = {
  id?: string;
  code: string;
  name: string;
  icon: string;
  default_method: FaDepreciationMethod;
  default_useful_life_years: string;
  default_residual_percent: string;
  default_reducing_rate: string;
  is_active: boolean;
  accounts: Record<AccountKey, { id: string; label: string }>;
};

const blankAccounts = (): Draft["accounts"] =>
  Object.fromEntries(ACCOUNTS.map((a) => [a.key, { id: "", label: "" }])) as Draft["accounts"];

const emptyDraft = (): Draft => ({
  code: "",
  name: "",
  icon: "",
  default_method: "STRAIGHT_LINE",
  default_useful_life_years: "5",
  default_residual_percent: "0",
  default_reducing_rate: "",
  is_active: true,
  accounts: blankAccounts(),
});

function toDraft(c: FaCategory): Draft {
  const accounts = blankAccounts();
  for (const a of ACCOUNTS) {
    const id = c[a.key];
    const label = c[`${a.key.replace(/_id$/, "")}_label` as keyof FaCategory];
    accounts[a.key] = { id: id ?? "", label: (label as string | null) ?? "" };
  }
  return {
    id: c.id,
    code: c.code ?? "",
    name: c.name,
    icon: c.icon ?? "",
    default_method: c.default_method,
    default_useful_life_years: String(c.default_useful_life_years ?? ""),
    default_residual_percent: String(c.default_residual_percent ?? 0),
    default_reducing_rate: c.default_reducing_rate == null ? "" : String(c.default_reducing_rate),
    is_active: c.is_active,
    accounts,
  };
}

export default function FaCategorySetup() {
  const [rows, setRows] = useState<FaCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [picking, setPicking] = useState<AccountKey | null>(null);
  const [deleting, setDeleting] = useState<FaCategory | null>(null);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await faFetch<FaCategory[]>("/api/setup/fixed-assets/categories"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      setFormError("Please enter the category name.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const body = {
        code: draft.code,
        name: draft.name,
        icon: draft.icon,
        default_method: draft.default_method,
        default_useful_life_years: Number(draft.default_useful_life_years) || 1,
        default_residual_percent: Number(draft.default_residual_percent) || 0,
        default_reducing_rate: draft.default_reducing_rate === "" ? null : Number(draft.default_reducing_rate),
        is_active: draft.is_active,
        ...Object.fromEntries(ACCOUNTS.map((a) => [a.key, draft.accounts[a.key].id || null])),
      };
      await faFetch(draft.id ? `/api/setup/fixed-assets/categories/${draft.id}` : "/api/setup/fixed-assets/categories", {
        method: draft.id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      setDraft(null);
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not save the category.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await faFetch(`/api/setup/fixed-assets/categories/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the category.");
      setDeleting(null);
    } finally {
      setSaving(false);
    }
  };

  const onPick = (rec: GLAccountLookupRecord) => {
    if (!picking || !draft) return;
    setDraft({ ...draft, accounts: { ...draft.accounts, [picking]: { id: rec.id, label: `${rec.code} – ${rec.name}` } } });
    setPicking(null);
  };

  const shown = rows.filter((r) => !search.trim() || `${r.code ?? ""} ${r.name}`.toLowerCase().includes(search.trim().toLowerCase()));
  const missingAccounts = (c: FaCategory) => ACCOUNTS.filter((a) => !c[a.key]).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full sm:w-72">
          <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search categories..." className={`${inputClass} pl-8`} />
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError("");
            setDraft(emptyDraft());
          }}
          className={btnPrimary}
        >
          <Icon icon="tabler:plus" />
          Add Category
        </button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
            <tr>
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2">Method</th>
              <th className="px-3 py-2 text-right">Life (Yrs)</th>
              <th className="px-3 py-2 text-right">Residual %</th>
              <th className="px-3 py-2">Accumulated Dep. / Expense</th>
              <th className="px-3 py-2 text-right">Assets</th>
              <th className="px-3 py-2">Status</th>
              <th className="w-20 px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400">
                  Loading...
                </td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400">
                  No categories yet. Add one to start registering assets.
                </td>
              </tr>
            ) : (
              shown.map((c, i) => (
                <tr key={c.id} className={`${i % 2 ? "bg-slate-50/60 dark:bg-slate-800/20" : ""} hover:bg-emerald-50/40`}>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                        <Icon icon={categoryIcon(c.name, c.icon)} />
                      </span>
                      <span>
                        <span className="block font-semibold text-slate-900 dark:text-slate-100">{c.name}</span>
                        {c.code && <span className="block text-[11px] text-slate-500">{c.code}</span>}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{FA_METHOD_LABELS[c.default_method]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.default_useful_life_years}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{Number(c.default_residual_percent).toFixed(2)}</td>
                  <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                    <span className="block truncate">{c.accum_depr_account_label || "—"}</span>
                    <span className="block truncate">{c.depr_expense_account_label || "—"}</span>
                    {missingAccounts(c) > 0 && (
                      <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                        <Icon icon="tabler:alert-triangle" />
                        {missingAccounts(c)} account(s) not set
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.asset_count ?? 0}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        c.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {c.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex justify-end gap-1">
                      <button
                        type="button"
                        title="Edit"
                        onClick={() => {
                          setFormError("");
                          setDraft(toDraft(c));
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                      >
                        <Icon icon="tabler:pencil" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        onClick={() => setDeleting(c)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50"
                      >
                        <Icon icon="tabler:trash" />
                      </button>
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* EDITOR */}
      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                <Icon icon="tabler:category" className="text-2xl text-emerald-600" />
                {draft.id ? "Edit Asset Category" : "New Asset Category"}
              </h3>
              <button type="button" onClick={() => setDraft(null)} className="text-slate-400 hover:text-slate-700" title="Close">
                <Icon icon="tabler:x" className="text-xl" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto p-5">
              {formError && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{formError}</div>}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="Category Name" required className="sm:col-span-2">
                  <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Motor Vehicles" className={inputClass} />
                </Field>
                <Field label="Code">
                  <input value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} placeholder="e.g. MV" className={inputClass} />
                </Field>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Depreciation defaults</h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                  <Field label="Method">
                    <FaSelect
                      value={draft.default_method}
                      onChange={(v) => setDraft({ ...draft, default_method: v as FaDepreciationMethod })}
                      options={(Object.keys(FA_METHOD_LABELS) as FaDepreciationMethod[]).map((m) => ({ value: m, label: FA_METHOD_LABELS[m] }))}
                    />
                  </Field>
                  <Field label="Useful Life (Years)">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={draft.default_useful_life_years}
                      onChange={(e) => setDraft({ ...draft, default_useful_life_years: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Residual Value %">
                    <input
                      type="number"
                      min="0"
                      max="99"
                      step="0.01"
                      value={draft.default_residual_percent}
                      onChange={(e) => setDraft({ ...draft, default_residual_percent: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Reducing Rate %">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={draft.default_reducing_rate}
                      disabled={draft.default_method !== "REDUCING_BALANCE"}
                      onChange={(e) => setDraft({ ...draft, default_reducing_rate: e.target.value })}
                      placeholder="From life"
                      className={inputClass}
                    />
                  </Field>
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">G/L accounts</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {ACCOUNTS.map((a) => {
                    const v = draft.accounts[a.key];
                    return (
                      <Field key={a.key} label={a.label}>
                        <div className="flex gap-1.5">
                          <input
                            readOnly
                            value={v.label}
                            placeholder="Select account"
                            onClick={() => setPicking(a.key)}
                            className={`${inputClass} cursor-pointer`}
                            title={a.hint}
                          />
                          {v.id && (
                            <button
                              type="button"
                              title="Clear"
                              onClick={() => setDraft({ ...draft, accounts: { ...draft.accounts, [a.key]: { id: "", label: "" } } })}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-500 hover:bg-slate-50"
                            >
                              <Icon icon="tabler:x" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Find account"
                            onClick={() => setPicking(a.key)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-emerald-700 hover:bg-emerald-50"
                          >
                            <Icon icon="tabler:search" />
                          </button>
                        </div>
                        <p className="mt-0.5 text-[10px] text-slate-400">{a.hint}</p>
                      </Field>
                    );
                  })}
                </div>
              </div>

              <label className="flex w-fit items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} className="h-4 w-4 accent-emerald-700" />
                Active
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className={btnSecondary}>
                Cancel
              </button>
              <button type="button" onClick={() => void save()} disabled={saving} className={btnPrimary}>
                {saving ? <Icon icon="tabler:loader-2" className="animate-spin" /> : <Icon icon="tabler:device-floppy" />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {picking && <GLAccountLookupModal open onClose={() => setPicking(null)} onSelect={onPick} />}

      <ConfirmModal
        open={Boolean(deleting)}
        title="Delete category?"
        message={
          <>
            <span className="font-semibold">{deleting?.name}</span> and its sub-categories will be deleted. Categories used by assets can&apos;t be
            deleted.
          </>
        }
        confirmLabel="Delete"
        busy={saving}
        onConfirm={() => void remove()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
