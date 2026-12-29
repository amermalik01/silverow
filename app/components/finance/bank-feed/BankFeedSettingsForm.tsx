// app/components/finance/bank-feed/BankFeedSettingsForm.tsx
// Finance › Bank Feed › Settings: matching window and tolerance, when an account counts as
// not imported lately, and the default G/L account for journals made from bank lines.

"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import AccountPicker from "@/app/components/hr/payroll/AccountPicker";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { BankFeedSettingsRecord } from "@/types/finance/bank-feed";
import type { PayrollAccountRef } from "@/types/hr/payroll";

import { BANK_FEED_API, ErrorNote, FormField, RecordHeader, RecordTabs, Section, errorText, fetchData, outlineButton, sendJson, solidButton } from "./bankFeedUi";

export default function BankFeedSettingsForm() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const { data, error: loadError, mutate } = useSWR<BankFeedSettingsRecord, Error>(`${BANK_FEED_API}/settings`, fetchData<BankFeedSettingsRecord>);
  const [form, setForm] = useState<BankFeedSettingsRecord | null>(null);
  const [account, setAccount] = useState<PayrollAccountRef | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = (s: BankFeedSettingsRecord) => {
    setForm(s);
    if (s.suspense_account_id && s.suspense_account_label) {
      const [code, ...rest] = s.suspense_account_label.split(" - ");
      setAccount({ id: s.suspense_account_id, code, name: rest.join(" - ") });
    } else setAccount(null);
  };
  useEffect(() => {
    if (data && !editing) load(data);
  }, [data, editing]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError("");
    try {
      const saved = await sendJson<BankFeedSettingsRecord>(`${BANK_FEED_API}/settings`, "PUT", {
        match_date_window: form.match_date_window,
        amount_tolerance: form.amount_tolerance,
        stale_after_days: form.stale_after_days,
        suspense_account_id: account?.id ?? null,
        notify_emails: form.notify_emails,
      });
      await mutate(saved, { revalidate: false });
      load(saved);
      setEditing(false);
      toast.success("Bank feed settings saved");
    } catch (err) {
      setError(errorText(err, "Could not save the settings"));
    } finally {
      setSaving(false);
    }
  };

  const ro = !editing;
  const set = (patch: Partial<BankFeedSettingsRecord>) => setForm((f) => (f ? { ...f, ...patch } : f));

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Finance" }, { label: "Bank Feed", href: `/${slug}/finance/bank-feed` }, { label: "Settings" }]} />
      <RecordHeader
        icon="tabler:settings"
        title="Bank Feed Settings"
        subtitle={<span>How bank lines are matched and which accounts need a statement.</span>}
        actions={
          editing ? (
            <>
              <button type="button" onClick={() => void save()} disabled={saving} className={solidButton}>
                {saving ? "Saving…" : "Save"}
              </button>
              <button type="button" onClick={() => (setEditing(false), setError(""))} disabled={saving} className={outlineButton}>
                Cancel
              </button>
            </>
          ) : (
            can("bank_feed.edit") && (
              <button type="button" onClick={() => setEditing(true)} className={outlineButton}>
                <Icon icon="lucide:pencil" className="text-emerald-600" />
                Edit
              </button>
            )
          )
        }
      />
      <ErrorNote message={loadError?.message ?? error} />
      {form && (
        <EmployeeFormLook>
          <RecordTabs tabs={[{ id: "general", label: "General", icon: "tabler:list-details" }]} active="general" onChange={() => undefined}>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <Section title="Matching" icon="tabler:link" description="Which ledger entries are suggested for a bank line.">
                <FormField
                  label="Date Window (days)"
                  type="number"
                  min={0}
                  max={90}
                  value={form.match_date_window}
                  onChange={(v) => set({ match_date_window: Math.max(0, Math.min(90, Number(v) || 0)) })}
                  disabled={ro}
                />
                <FormField
                  label="Amount Tolerance"
                  type="number"
                  step={0.01}
                  min={0}
                  value={form.amount_tolerance}
                  onChange={(v) => set({ amount_tolerance: Math.max(0, Number(v) || 0) })}
                  disabled={ro}
                />
                <p className="text-xs text-slate-500">
                  A ledger entry is a “same amount” suggestion when it is within the tolerance (0 = exact), and is shown when posted within twice the window of
                  the bank date.
                </p>
              </Section>
              <div className="space-y-4">
                <Section title="Statements" icon="tabler:cloud-upload">
                  <FormField
                    label="Stale After (days)"
                    type="number"
                    min={1}
                    max={365}
                    value={form.stale_after_days}
                    onChange={(v) => set({ stale_after_days: Math.max(1, Math.min(365, Number(v) || 1)) })}
                    disabled={ro}
                  />
                  <FormField label="Notify Emails" value={form.notify_emails ?? ""} onChange={(v) => set({ notify_emails: v || null })} disabled={ro} placeholder="finance@company.com" />
                  <p className="text-xs text-slate-500">The dashboard flags active accounts without a statement for this many days. Emails are used by automatic imports (later phase).</p>
                </Section>
                <Section title="New Journals" icon="tabler:notebook" description="Suggested G/L account when a journal is made from a bank line.">
                  <AccountPicker label="Default Account" value={account} onChange={setAccount} disabled={ro} hint="For example a suspense or bank charges account" />
                </Section>
              </div>
            </div>
          </RecordTabs>
        </EmployeeFormLook>
      )}
    </div>
  );
}
