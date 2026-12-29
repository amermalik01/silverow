// app/components/finance/bank-feed/AccountRecord.tsx
// Add / change a bank feed account: the bank or card account, its G/L account, where the first
// reconciliation starts, and the column layout of its statement exports. Notes and attachments
// as on the other records.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import AccountPicker from "@/app/components/hr/payroll/AccountPicker";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import AttachmentsTab from "@/app/components/shared/AttachmentsTab";
import NotesTab from "@/app/components/shared/NotesTab";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { FeedAccount, ImportTemplate } from "@/types/finance/bank-feed";
import type { PayrollAccountRef } from "@/types/hr/payroll";

import TemplateEditor, { BLANK_TEMPLATE } from "./TemplateEditor";
import {
  BANK_FEED_API,
  ErrorNote,
  FormField,
  RecordHeader,
  RecordTabs,
  Section,
  SelectField,
  SwitchPill,
  errorText,
  fetchData,
  fieldRowClass,
  inputClass,
  labelClass,
  money,
  outlineButton,
  sendJson,
  shortDate,
  solidButton,
} from "./bankFeedUi";

type Form = {
  name: string;
  account_type: "bank" | "credit_card";
  bank_account_id: string;
  bank_name: string;
  account_mask: string;
  currency: string;
  opening_balance: number;
  opening_balance_date: string;
  is_active: boolean;
  notes: string;
};

const BLANK: Form = {
  name: "",
  account_type: "bank",
  bank_account_id: "",
  bank_name: "",
  account_mask: "",
  currency: "GBP",
  opening_balance: 0,
  opening_balance_date: "",
  is_active: true,
  notes: "",
};

type Tab = "general" | "template" | "notes" | "attachments";

const NO_ERRORS: Record<string, string> = {};

const splitLabel = (label: string, id: string): PayrollAccountRef => {
  const [code, ...rest] = label.split(" - ");
  return { id, code, name: rest.join(" - ") };
};

export default function AccountRecord({ id }: { id?: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const isNew = !id;
  const { data, error: loadError, mutate } = useSWR<FeedAccount, Error>(id ? `${BANK_FEED_API}/accounts/${id}` : null, fetchData<FeedAccount>);
  const { data: bankAccounts } = useSWR<{ id: string; label: string; currency: string | null }[], Error>(
    `${BANK_FEED_API}/accounts/bank-accounts`,
    fetchData<{ id: string; label: string; currency: string | null }[]>,
  );
  const [form, setForm] = useState<Form>(BLANK);
  const [gl, setGl] = useState<PayrollAccountRef | null>(null);
  const [template, setTemplate] = useState<ImportTemplate | null>(null);
  const [editing, setEditing] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("general");

  const load = (a: FeedAccount) => {
    setForm({
      name: a.name,
      account_type: a.account_type,
      bank_account_id: a.bank_account_id ?? "",
      bank_name: a.bank_name ?? "",
      account_mask: a.account_mask ?? "",
      currency: a.currency,
      opening_balance: a.opening_balance,
      opening_balance_date: a.opening_balance_date ?? "",
      is_active: a.is_active,
      notes: a.notes ?? "",
    });
    setGl(a.gl_account_label ? splitLabel(a.gl_account_label, a.gl_account_id) : { id: a.gl_account_id, code: "", name: "" });
    setTemplate(a.import_template);
  };
  useEffect(() => {
    if (data && !editing) load(data);
  }, [data, editing]);

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const ro = !editing;
  const locked = Boolean(data?.reconciled_date);

  const save = async () => {
    if (!form.name.trim()) return setError("Enter the account name.");
    if (!gl) return setError("Choose the G/L account the bank's money is posted to.");
    setSaving(true);
    setError("");
    try {
      const body = {
        ...form,
        gl_account_id: gl.id,
        bank_account_id: form.bank_account_id || null,
        opening_balance_date: form.opening_balance_date || null,
        import_template: template,
      };
      const saved = await sendJson<FeedAccount>(isNew ? `${BANK_FEED_API}/accounts` : `${BANK_FEED_API}/accounts/${id}`, isNew ? "POST" : "PUT", body);
      toast.success(`${saved.name} saved`);
      if (isNew) router.replace(`/${slug}/finance/bank-feed/accounts/${saved.id}`);
      else {
        await mutate(saved, { revalidate: false });
        load(saved);
        setEditing(false);
      }
    } catch (err) {
      setError(errorText(err, "Could not save the account"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!data) return;
    if (!(await confirm({ title: `Delete ${data.name}?`, description: "Only an account without statement imports can be deleted.", confirmLabel: "Delete", tone: "danger" }))) return;
    try {
      await sendJson(`${BANK_FEED_API}/accounts/${id}`, "DELETE");
      toast.success(`${data.name} deleted`);
      router.push(`/${slug}/finance/bank-feed/accounts`);
    } catch (err) {
      toast.error(errorText(err, "Could not delete the account"));
    }
  };

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "general", label: "General", icon: "tabler:list-details" },
    { id: "template", label: "Import Template", icon: "tabler:columns-3" },
    ...(isNew
      ? []
      : [
          { id: "notes" as Tab, label: "Notes", icon: "tabler:notes" },
          { id: "attachments" as Tab, label: "Attachments", icon: "tabler:paperclip" },
        ]),
  ];

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "Finance" },
          { label: "Bank Feed", href: `/${slug}/finance/bank-feed` },
          { label: "Accounts", href: `/${slug}/finance/bank-feed/accounts` },
          { label: isNew ? "New" : (data?.name ?? "Account") },
        ]}
      />
      <RecordHeader
        icon={form.account_type === "credit_card" ? "tabler:credit-card" : "tabler:building-bank"}
        title={isNew ? "New Bank Feed Account" : form.name || "Account"}
        subtitle={
          !isNew && data ? (
            <>
              <span>{data.gl_account_label}</span>
              {data.account_mask && <>· <span className="font-mono">{data.account_mask}</span></>}·<span>{data.currency}</span>
            </>
          ) : (
            <span>A bank or credit card account whose statements you import.</span>
          )
        }
        chip={
          !isNew && (
            <span
              className={`ml-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${form.is_active ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-500"}`}
            >
              {form.is_active ? "Active" : "Inactive"}
            </span>
          )
        }
        actions={
          editing ? (
            <>
              <button type="button" onClick={() => void save()} disabled={saving} className={solidButton}>
                {saving ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => (isNew ? router.back() : (setEditing(false), setError(""), data && load(data)))}
                disabled={saving}
                className={outlineButton}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              {can("bank_feed.create") && data?.is_active && (
                <Link href={`/${slug}/finance/bank-feed/imports/new?account=${id}`} className={solidButton}>
                  <Icon icon="tabler:upload" />
                  Import statement
                </Link>
              )}
              {can("bank_feed.edit") && (
                <button type="button" onClick={() => setEditing(true)} className={outlineButton}>
                  <Icon icon="lucide:pencil" className="text-emerald-600" />
                  Edit
                </button>
              )}
              {can("bank_feed.delete") && (
                <button type="button" onClick={() => void remove()} className={outlineButton}>
                  <Icon icon="tabler:trash" className="text-rose-600" />
                  Delete
                </button>
              )}
              <button type="button" onClick={() => router.push(`/${slug}/finance/bank-feed/accounts`)} className={outlineButton}>
                Close
              </button>
            </>
          )
        }
        tiles={
          data
            ? [
                { icon: "tabler:book", label: "Ledger balance", value: money(data.ledger_balance, data.currency), sub: "all posted entries" },
                {
                  icon: "tabler:file-dollar",
                  label: "Statement balance",
                  value: money(data.statement_balance, data.currency),
                  sub: data.statement_date ? `on ${shortDate(data.statement_date)}` : "no statement yet",
                },
                { icon: "tabler:link", label: "To match", value: String(data.unmatched_count), sub: data.proposed_count ? `${data.proposed_count} waiting for approval` : undefined },
                {
                  icon: "tabler:scale",
                  label: "Reconciled to",
                  value: data.reconciled_date ? shortDate(data.reconciled_date) : "Never",
                  sub: data.reconciled_balance !== null ? money(data.reconciled_balance, data.currency) : undefined,
                },
              ]
            : undefined
        }
      />
      <ErrorNote message={loadError?.message ?? error} />
      {(isNew || data) && (
        <EmployeeFormLook>
          <RecordTabs tabs={tabs} active={tab} onChange={setTab}>
            {tab === "general" && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <Section title="Account" icon="tabler:building-bank">
                  <FormField label="Name" required value={form.name} onChange={(v) => set({ name: v })} disabled={ro} placeholder="Barclays current account" />
                  <SelectField
                    label="Type"
                    value={form.account_type}
                    onChange={(v) => set({ account_type: (v || "bank") as Form["account_type"] })}
                    disabled={ro}
                    options={[
                      { value: "bank", label: "Bank account" },
                      { value: "credit_card", label: "Credit card" },
                    ]}
                  />
                  <FormField label="Bank" value={form.bank_name} onChange={(v) => set({ bank_name: v })} disabled={ro} placeholder="Barclays" />
                  <FormField label="Number" value={form.account_mask} onChange={(v) => set({ account_mask: v })} disabled={ro} placeholder="****1234" />
                  <FormField label="Currency" value={form.currency} onChange={(v) => set({ currency: v.toUpperCase().slice(0, 3) })} disabled={ro} />
                  <div className={fieldRowClass}>
                    <label className={labelClass}>Active</label>
                    <div className="sm:col-span-2">
                      <SwitchPill checked={form.is_active} disabled={ro} onChange={(v) => set({ is_active: v })} label={form.is_active ? "Statements can be imported" : "Inactive"} />
                    </div>
                  </div>
                </Section>
                <div className="space-y-4">
                  <Section title="Accounting" icon="tabler:book" description="Bank lines are matched to the entries posted on this G/L account.">
                    <AccountPicker label="G/L Account" value={gl} onChange={setGl} disabled={ro} required />
                    <div className={fieldRowClass}>
                      <label className={labelClass}>Company Bank Account</label>
                      <select
                        value={form.bank_account_id}
                        onChange={(e) => set({ bank_account_id: e.target.value })}
                        disabled={ro}
                        className={`${inputClass} sm:col-span-2`}
                      >
                        <option value="">Not linked</option>
                        {(bankAccounts ?? []).map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </Section>
                  <Section
                    title="First Reconciliation"
                    icon="tabler:flag"
                    description={locked ? "Fixed: the account has been reconciled." : "The statement balance the first reconciliation starts from."}
                  >
                    <FormField
                      label="Opening Balance"
                      type="number"
                      step={0.01}
                      value={form.opening_balance}
                      onChange={(v) => set({ opening_balance: Number(v) || 0 })}
                      disabled={ro || locked}
                    />
                    <FormField
                      label="On Date"
                      type="date"
                      value={form.opening_balance_date}
                      onChange={(v) => set({ opening_balance_date: v })}
                      disabled={ro || locked}
                    />
                    <p className="text-xs text-slate-500">Ledger entries on or before this date are part of the opening balance and are not listed to reconcile.</p>
                  </Section>
                  <Section title="Notes" icon="tabler:note">
                    <textarea
                      value={form.notes}
                      onChange={(e) => set({ notes: e.target.value })}
                      disabled={ro}
                      rows={3}
                      maxLength={2000}
                      className={`${inputClass} h-auto py-1.5`}
                    />
                  </Section>
                </div>
              </div>
            )}
            {tab === "template" && (
              <Section
                title="Import Template"
                icon="tabler:columns-3"
                description="Which column of the bank's CSV / Excel export holds what. Easiest set up from the first import: it is kept for the account."
                actions={
                  !ro && (
                    <button type="button" onClick={() => setTemplate(template ? null : BLANK_TEMPLATE)} className={outlineButton}>
                      {template ? "Clear (recognise from headers)" : "Set the columns"}
                    </button>
                  )
                }
              >
                {template ? (
                  <TemplateEditor value={template} onChange={setTemplate} disabled={ro} />
                ) : (
                  <p className="text-sm text-slate-500">
                    No template: the columns are recognised from the file&apos;s header row (Date, Description, Amount or Paid in / Paid out, Balance…).
                  </p>
                )}
              </Section>
            )}
            {tab === "notes" && id && <NotesTab module="bank_feed_account" recordId={id} readonly={!can("bank_feed.edit")} errors={NO_ERRORS} />}
            {tab === "attachments" && id && <AttachmentsTab module="bank_feed_account" recordId={id} readonly={!can("bank_feed.edit")} sideBySide />}
          </RecordTabs>
        </EmployeeFormLook>
      )}
    </div>
  );
}
