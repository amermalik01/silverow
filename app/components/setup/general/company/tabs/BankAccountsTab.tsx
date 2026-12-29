// app/components/setup/general/company/tabs/BankAccountsTab.tsx
//
// The company's bank and credit card accounts: the one place they are kept. Each links to its
// G/L account; parties, orders, payments, journals and Bank Feed use these records.

"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import GLAccountLookupModal from "@/app/components/shared/modals/GLAccountLookupModal";

import MasterDropdown from "@/app/components/common/MasterDropdown";
import CurrencyDropdown from "@/app/components/common/CurrencyDropdown";
import {
  ConfirmDeleteModal,
  EmptyState,
  FieldRow,
  FormHeader,
  ListToolbar,
  SectionTitle,
  cardClass,
  errorInputClass,
  iconButtonClass,
  iconDangerButtonClass,
  inputClass,
  tableHeadRowClass,
  tableRowClass,
  tableWrapClass,
} from "./setupKit";

interface BankAccount {
  id?: string;
  account_name: string;
  preferred_name: string;
  sort_code: string;
  account_no: string;
  swift_code: string;
  iban: string;
  currency: string;
  gl_no: string;
  /** "bank" or "credit_card" */
  account_type: string;
  /** G/L account (chart_of_accounts.id) */
  account_id: string | null;
  gl_account_code?: string | null;
  gl_account_name?: string | null;
  // Bank Feed setup (read only)
  feed_account_id?: string | null;
  feed_active?: boolean | null;
  feed_last_import?: string | null;
  feed_reconciled_date?: string | null;
  feed_unmatched?: number | null;
  bank_name: string;
  address_line1: string;
  address_line2: string;
  city: string;
  county: string;
  postal_code: string;
  country_code: string;
  contact_name: string;
  mobile: string;
  telephone: string;
  fax: string;
  email: string;
}

type RequiredKey = "account_name" | "account_no" | "bank_name";

const REQUIRED: Record<RequiredKey, string> = {
  account_name: "Account name is required.",
  account_no: "Account number is required.",
  bank_name: "Bank name is required.",
};

/** "****1234" style mask for the list */
const maskAccount = (value?: string) =>
  value && value.length > 4 ? `•••• ${value.slice(-4)}` : value || "—";

const TYPE_LABEL: Record<string, { label: string; icon: string }> = {
  bank: { label: "Bank account", icon: "tabler:building-bank" },
  credit_card: { label: "Credit card", icon: "tabler:credit-card" },
};

export default function BankAccountsTab() {
  const { slug } = useParams<{ slug: string }>();
  const [glLookup, setGlLookup] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [mode, setMode] = useState<"list" | "form">("list");
  const [current, setCurrent] = useState<Partial<BankAccount>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<RequiredKey, string>>>({});
  const [deleteTarget, setDeleteTarget] = useState<BankAccount | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/setup/general/company/bank-accounts?search=${encodeURIComponent(search)}`,
      );
      if (res.ok) {
        const data = await res.json();
        setBankAccounts(Array.isArray(data) ? data : data.bankAccounts || []);
      }
    } catch (err) {
      console.error("Failed to fetch bank accounts:", err);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void fetchAccounts();
  }, [fetchAccounts]);

  const set = <K extends keyof BankAccount>(key: K, value: BankAccount[K]) => {
    setCurrent((prev) => ({ ...prev, [key]: value }));
    if (key in REQUIRED && errors[key as RequiredKey]) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const openForm = (bank?: BankAccount) => {
    setCurrent(bank ? { ...bank, account_type: bank.account_type || "bank" } : { currency: "GBP", country_code: "GB", account_type: "bank", account_id: null });
    setErrors({});
    setMode("form");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: Partial<Record<RequiredKey, string>> = {};
    (Object.keys(REQUIRED) as RequiredKey[]).forEach((key) => {
      if (!String(current[key] ?? "").trim()) nextErrors[key] = REQUIRED[key];
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch("/api/setup/general/company/bank-accounts", {
        method: current.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(current),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Failed to save bank account.");

      toast.success(current.id ? "Bank account updated." : "Bank account added.");
      setMode("list");
      setCurrent({});
      void fetchAccounts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save bank account.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/setup/general/company/bank-accounts?id=${deleteTarget.id}`, {
        method: "DELETE",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Failed to delete bank account.");
      toast.success("Bank account deleted.");
      setDeleteTarget(null);
      void fetchAccounts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete bank account.");
    } finally {
      setDeleting(false);
    }
  };

  /* ------------------------------ FORM ------------------------------ */
  if (mode === "form") {
    return (
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormHeader
          title={current.id ? "Edit Bank Account" : "Add Bank Account"}
          subtitle="Shown on invoices, used for payments and journals, and imported by Bank Feed."
          onBack={() => setMode("list")}
          saving={saving}
        />

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <section className={cardClass}>
            <SectionTitle icon="tabler:credit-card" title="Account Details" />
            <div className="space-y-3">
              <FieldRow label="Account Type">
                <select value={current.account_type || "bank"} onChange={(e) => set("account_type", e.target.value)} className={inputClass}>
                  <option value="bank">Bank account</option>
                  <option value="credit_card">Credit card</option>
                </select>
              </FieldRow>
              <FieldRow label="Account Name" required error={errors.account_name}>
                <input type="text" value={current.account_name || ""} onChange={(e) => set("account_name", e.target.value)} className={`${inputClass} ${errors.account_name ? errorInputClass : ""}`} />
              </FieldRow>
              <FieldRow label="Preferred Name">
                <input type="text" placeholder="e.g. Main GBP account" value={current.preferred_name || ""} onChange={(e) => set("preferred_name", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Sort Code">
                <input type="text" placeholder="00-00-00" value={current.sort_code || ""} onChange={(e) => set("sort_code", e.target.value)} className={`${inputClass} font-mono`} />
              </FieldRow>
              <FieldRow label="Account No." required error={errors.account_no}>
                <input type="text" value={current.account_no || ""} onChange={(e) => set("account_no", e.target.value)} className={`${inputClass} font-mono ${errors.account_no ? errorInputClass : ""}`} />
              </FieldRow>
              <FieldRow label="Swift Code / BIC">
                <input type="text" value={current.swift_code || ""} onChange={(e) => set("swift_code", e.target.value.toUpperCase())} className={`${inputClass} font-mono `} />
              </FieldRow>
              <FieldRow label="IBAN">
                <input type="text" value={current.iban || ""} onChange={(e) => set("iban", e.target.value.toUpperCase())} className={`${inputClass} font-mono `} />
              </FieldRow>
              <FieldRow label="Currency">
                <CurrencyDropdown
                  value={current.currency}
                  valueKey="code"
                  onChange={(val) => set("currency", val || "")}
                  className={inputClass}
                />
              </FieldRow>
              <FieldRow label="G/L Account">
                <div className="flex min-w-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGlLookup(true)}
                    className={`${inputClass} flex items-center gap-2 text-left ${current.account_id ? "" : "text-slate-400"}`}
                  >
                    <Icon icon="lucide:book-open" className="shrink-0 text-base text-emerald-600" />
                    <span className="truncate">
                      {current.account_id
                        ? `${current.gl_account_code ?? current.gl_no ?? ""} · ${current.gl_account_name ?? ""}`
                        : current.gl_no
                          ? `${current.gl_no} (not linked: choose the account)`
                          : "Choose the G/L account"}
                    </span>
                  </button>
                  {current.account_id && (
                    <button
                      type="button"
                      aria-label="Clear the G/L account"
                      onClick={() => setCurrent((prev) => ({ ...prev, account_id: null, gl_account_code: null, gl_account_name: null, gl_no: "" }))}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-500 hover:text-rose-600 dark:border-slate-700"
                    >
                      <Icon icon="tabler:x" />
                    </button>
                  )}
                </div>
              </FieldRow>
            </div>
          </section>

          <div className="space-y-4">
            <section className={cardClass}>
              <SectionTitle icon="tabler:building-bank" title="Bank" />
              <div className="space-y-3">
                <FieldRow label="Bank Name" required error={errors.bank_name}>
                  <input type="text" value={current.bank_name || ""} onChange={(e) => set("bank_name", e.target.value)} className={`${inputClass} ${errors.bank_name ? errorInputClass : ""}`} />
                </FieldRow>
                <FieldRow label="Address Line 1">
                  <input type="text" value={current.address_line1 || ""} onChange={(e) => set("address_line1", e.target.value)} className={inputClass} />
                </FieldRow>
                <FieldRow label="Address Line 2">
                  <input type="text" value={current.address_line2 || ""} onChange={(e) => set("address_line2", e.target.value)} className={inputClass} />
                </FieldRow>
                <FieldRow label="City / County">
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" placeholder="City" value={current.city || ""} onChange={(e) => set("city", e.target.value)} className={inputClass} />
                    <input type="text" placeholder="County" value={current.county || ""} onChange={(e) => set("county", e.target.value)} className={inputClass} />
                  </div>
                </FieldRow>
                <FieldRow label="Postcode / Country">
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" placeholder="Postcode" value={current.postal_code || ""} onChange={(e) => set("postal_code", e.target.value)} className={`${inputClass}`} />
                    <MasterDropdown
                      type="Country"
                      value={current.country_code || "GB"}
                      valueKey="code"
                      displayFormat="name"
                      onChange={(val) => set("country_code", val || "")}
                      className={inputClass}
                    />
                  </div>
                </FieldRow>
              </div>
            </section>

            <section className={cardClass}>
              <SectionTitle icon="tabler:address-book" title="Bank Contact" />
              <div className="space-y-3">
                <FieldRow label="Contact Name">
                  <input type="text" value={current.contact_name || ""} onChange={(e) => set("contact_name", e.target.value)} className={inputClass} />
                </FieldRow>
                <FieldRow label="Mobile / Telephone">
                  <div className="grid grid-cols-2 gap-2">
                    <input type="tel" placeholder="Mobile" value={current.mobile || ""} onChange={(e) => set("mobile", e.target.value)} className={inputClass} />
                    <input type="tel" placeholder="Telephone" value={current.telephone || ""} onChange={(e) => set("telephone", e.target.value)} className={inputClass} />
                  </div>
                </FieldRow>
                <FieldRow label="Fax">
                  <input type="text" value={current.fax || ""} onChange={(e) => set("fax", e.target.value)} className={inputClass} />
                </FieldRow>
                <FieldRow label="Email">
                  <input type="email" placeholder="e.g. myname@example.com" value={current.email || ""} onChange={(e) => set("email", e.target.value)} className={inputClass} />
                </FieldRow>
              </div>
            </section>
          </div>
        </div>
        {glLookup && (
          <GLAccountLookupModal
            open
            onClose={() => setGlLookup(false)}
            onSelect={(a) => {
              setCurrent((prev) => ({ ...prev, account_id: a.id, gl_account_code: a.code, gl_account_name: a.name, gl_no: a.code }));
              setGlLookup(false);
            }}
          />
        )}
        {current.id && (
          <section className={cardClass}>
            <SectionTitle icon="tabler:arrows-exchange" title="Bank Feed" />
            {current.feed_account_id ? (
              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  {current.feed_active ? "Set up" : "Set up · inactive"}
                </span>
                <span>Last import {current.feed_last_import ?? "never"}</span>
                <span>· reconciled to {current.feed_reconciled_date ?? "never"}</span>
                {(current.feed_unmatched ?? 0) > 0 && <span className="text-amber-700">· {current.feed_unmatched} to match</span>}
                <Link href={`/${slug}/finance/bank-feed/accounts/${current.feed_account_id}`} className="ml-auto font-semibold text-emerald-700 hover:underline">
                  Open in Bank Feed
                </Link>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600 dark:text-slate-400">
                Not set up: import this account&apos;s statements to match and reconcile them.
                <Link
                  href={`/${slug}/finance/bank-feed/accounts/new?bank=${current.id}`}
                  className="ml-auto font-semibold text-emerald-700 hover:underline"
                >
                  Set up Bank Feed
                </Link>
              </div>
            )}
          </section>
        )}
      </form>
    );
  }

  /* ------------------------------ LIST ------------------------------ */
  return (
    <div className="space-y-4">
      <ListToolbar
        search={search}
        onSearch={setSearch}
        placeholder="Search bank accounts..."
        count={bankAccounts.length}
        addLabel="Add Bank Account"
        onAdd={() => openForm()}
      />

      {loading && bankAccounts.length === 0 ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
      ) : bankAccounts.length === 0 ? (
        <EmptyState
          icon="tabler:building-bank"
          text={search ? "No bank accounts match your search." : 'No bank accounts yet. Click "Add Bank Account" to add one.'}
        />
      ) : (
        <div className={tableWrapClass}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Bank</th>
                  <th className="px-3 py-2.5">Currency</th>
                  <th className="px-3 py-2.5">G/L Account</th>
                  <th className="px-3 py-2.5">Sort Code</th>
                  <th className="px-3 py-2.5">Account No.</th>
                  <th className="px-3 py-2.5">Bank Feed</th>
                  <th className="w-24 px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {bankAccounts.map((bank) => (
                  <tr key={bank.id} className={tableRowClass}>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                          <Icon icon={(TYPE_LABEL[bank.account_type] ?? TYPE_LABEL.bank).icon} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-black dark:text-slate-100">
                            {bank.preferred_name || bank.account_name}
                          </p>
                          {bank.preferred_name && (
                            <p className="truncate text-[11px] text-slate-500">{bank.account_name}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{(TYPE_LABEL[bank.account_type] ?? TYPE_LABEL.bank).label}</td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{bank.bank_name}</td>
                    <td className="px-3 py-2.5">
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-400">
                        {bank.currency || "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      {bank.account_id ? (
                        <span>
                          <span className="font-mono text-xs">{bank.gl_account_code}</span> {bank.gl_account_name}
                        </span>
                      ) : (
                        <span className="text-xs text-amber-700" title="Choose the G/L account in the form">
                          {bank.gl_no ? `${bank.gl_no} · not linked` : "Not set"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">{bank.sort_code || "—"}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">{maskAccount(bank.account_no)}</td>
                    <td className="px-3 py-2.5">
                      {bank.feed_account_id ? (
                        <Link
                          href={`/${slug}/finance/bank-feed/accounts/${bank.feed_account_id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                        >
                          <Icon icon="tabler:circle-check" />
                          {(bank.feed_unmatched ?? 0) > 0 ? `${bank.feed_unmatched} to match` : "Set up"}
                        </Link>
                      ) : (
                        <Link href={`/${slug}/finance/bank-feed/accounts/new?bank=${bank.id}`} className="text-xs text-slate-500 hover:text-emerald-700 hover:underline">
                          Set up
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        <button type="button" onClick={() => openForm(bank)} className={iconButtonClass} title="Edit">
                          <Icon icon="tabler:pencil" className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget(bank)} className={iconDangerButtonClass} title="Delete">
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete bank account?"
        message={
          <>
            <strong>{deleteTarget?.preferred_name || deleteTarget?.account_name}</strong> at{" "}
            {deleteTarget?.bank_name} will be removed. This cannot be undone.
          </>
        }
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
