// app/components/hr/payroll/PayElementRecord.tsx
// Add / change a pay element: how it is worked out, its tax / NI / pension treatment and the
// G/L account it posts to. Same look as the employee record.

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PayElement, PayElementInput, PayrollAccountRef } from "@/types/hr/payroll";

import AccountPicker from "./AccountPicker";
import {
  ErrorNote,
  FormField,
  PAYROLL_API,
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
  outlineButton,
  sendJson,
  solidButton,
} from "./payrollUi";

const BLANK: PayElementInput = {
  code: "",
  name: "",
  kind: "earning",
  calculation: "fixed",
  default_amount: 0,
  taxable: true,
  niable: true,
  pensionable: false,
  gl_account_id: null,
  is_active: true,
  sort_order: 0,
  description: null,
};

export default function PayElementRecord({ id }: { id?: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const isNew = !id;
  const { data, error: loadError } = useSWR<PayElement, Error>(id ? `${PAYROLL_API}/elements/${id}` : null, fetchData<PayElement>);
  const [form, setForm] = useState<PayElementInput>(BLANK);
  const [account, setAccount] = useState<PayrollAccountRef | null>(null);
  const [editing, setEditing] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = (e: PayElement) => {
    const { id: _id, gl_account_code, gl_account_name, employee_count: _n, ...rest } = e;
    setForm(rest);
    setAccount(e.gl_account_id ? { id: e.gl_account_id, code: gl_account_code ?? "", name: gl_account_name ?? "" } : null);
  };
  useEffect(() => {
    if (data && !editing) load(data);
  }, [data, editing]);

  const set = (patch: Partial<PayElementInput>) => setForm((f) => ({ ...f, ...patch }));
  const ro = !editing;
  const earning = form.kind === "earning";

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const body = { ...form, gl_account_id: account?.id ?? null };
      const saved = await sendJson<PayElement>(isNew ? `${PAYROLL_API}/elements` : `${PAYROLL_API}/elements/${id}`, isNew ? "POST" : "PUT", body);
      toast.success(`${saved.name} saved`);
      if (isNew) router.replace(`/${slug}/hr/payroll/elements/${saved.id}`);
      else {
        load(saved);
        setEditing(false);
      }
    } catch (err) {
      setError(errorText(err, "Could not save the pay element"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!data) return;
    if (!(await confirm({ title: `Delete ${data.name}?`, confirmLabel: "Delete", tone: "danger" }))) return;
    try {
      await sendJson(`${PAYROLL_API}/elements/${id}`, "DELETE");
      toast.success(`${data.name} deleted`);
      router.push(`/${slug}/hr/payroll/elements`);
    } catch (err) {
      toast.error(errorText(err, "Could not delete the pay element"));
    }
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "HR" },
          { label: "Payroll", href: `/${slug}/hr/payroll` },
          { label: "Pay Elements", href: `/${slug}/hr/payroll/elements` },
          { label: isNew ? "New" : (data?.name ?? "Pay element") },
        ]}
      />
      <RecordHeader
        icon={earning ? "tabler:circle-plus" : "tabler:circle-minus"}
        title={isNew ? "New Pay Element" : form.name || "Pay element"}
        subtitle={!isNew && data ? <span>{data.code} · given to {data.employee_count} employees</span> : <span>A payment or deduction used on payslips.</span>}
        chip={
          !isNew && (
            <span className={`ml-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${form.is_active ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
              {form.is_active ? "Active" : "Off"}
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
              {can("hr_payroll.edit") && (
                <button type="button" onClick={() => setEditing(true)} className={outlineButton}>
                  <Icon icon="lucide:pencil" className="text-emerald-600" />
                  Edit
                </button>
              )}
              {can("hr_payroll.delete") && (
                <button type="button" onClick={() => void remove()} className={outlineButton}>
                  <Icon icon="tabler:trash" className="text-rose-600" />
                  Delete
                </button>
              )}
              <button type="button" onClick={() => router.push(`/${slug}/hr/payroll/elements`)} className={outlineButton}>
                Close
              </button>
            </>
          )
        }
      />
      <ErrorNote message={loadError?.message ?? error} />
      {(isNew || data) && (
        <EmployeeFormLook>
          <RecordTabs tabs={[{ id: "general", label: "General", icon: "tabler:list-details" }]} active="general" onChange={() => undefined}>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <Section title="Pay Element" icon="tabler:list-details">
                <FormField label="Code" required value={form.code} onChange={(v) => set({ code: v.toUpperCase() })} disabled={ro} placeholder="BONUS" />
                <FormField label="Name" required value={form.name} onChange={(v) => set({ name: v })} disabled={ro} placeholder="Performance bonus" />
                <SelectField
                  label="Type"
                  value={form.kind}
                  onChange={(v) => {
                    const kind = (v || "earning") as PayElementInput["kind"];
                    set(kind === "earning" ? { kind, taxable: true, niable: true } : { kind, taxable: false, niable: false, pensionable: false });
                  }}
                  disabled={ro}
                  options={[
                    { value: "earning", label: "Payment (adds to pay)" },
                    { value: "deduction", label: "Deduction (taken from pay)" },
                  ]}
                />
                <SelectField
                  label="Worked Out As"
                  value={form.calculation}
                  onChange={(v) => set({ calculation: (v || "fixed") as PayElementInput["calculation"] })}
                  disabled={ro}
                  options={[
                    { value: "fixed", label: "A fixed amount each pay run" },
                    { value: "percent_of_basic", label: "A % of basic pay" },
                    { value: "hours", label: "Hours × hourly rate" },
                  ]}
                />
                <FormField
                  label={form.calculation === "percent_of_basic" ? "Default %" : form.calculation === "hours" ? "Default Rate" : "Default Amount"}
                  type="number"
                  step={0.01}
                  value={form.default_amount}
                  onChange={(v) => set({ default_amount: Number(v) || 0 })}
                  disabled={ro}
                />
                <FormField label="Sort Order" type="number" value={form.sort_order} onChange={(v) => set({ sort_order: Number(v) || 0 })} disabled={ro} />
                <div className={fieldRowClass}>
                  <label className={labelClass}>Active</label>
                  <div className="sm:col-span-2">
                    <SwitchPill checked={form.is_active} disabled={ro} onChange={(v) => set({ is_active: v })} label={form.is_active ? "Can be used" : "Switched off"} />
                  </div>
                </div>
                <div className={fieldRowClass}>
                  <label className={labelClass}>Description</label>
                  <textarea
                    value={form.description ?? ""}
                    onChange={(e) => set({ description: e.target.value })}
                    disabled={ro}
                    rows={2}
                    className={`${inputClass} h-auto py-1.5 sm:col-span-2`}
                  />
                </div>
              </Section>

              <div className="space-y-4">
                <Section title="Tax, NI & Pension" icon="tabler:receipt-tax" description={earning ? "What this payment counts towards." : "Whether it is taken before tax or NI."}>
                  {[
                    { key: "taxable" as const, label: earning ? "Subject to PAYE" : "Taken before tax", hint: earning ? "Counts as taxable pay" : "e.g. payroll giving" },
                    { key: "niable" as const, label: earning ? "Subject to NI" : "Taken before NI", hint: earning ? "Counts as NI-able pay" : "Rare: e.g. some salary sacrifice" },
                    ...(earning ? [{ key: "pensionable" as const, label: "Pensionable", hint: "Counts towards pension contributions" }] : []),
                  ].map((f) => (
                    <div key={f.key} className={fieldRowClass}>
                      <label className={labelClass}>{f.label}</label>
                      <div className="sm:col-span-2">
                        <SwitchPill checked={form[f.key]} disabled={ro} onChange={(v) => set({ [f.key]: v })} label={form[f.key] ? `Yes · ${f.hint}` : "No"} />
                      </div>
                    </div>
                  ))}
                </Section>
                <Section title="Accounting" icon="tabler:book" description="Leave empty to post with gross pay / other deductions (Payroll › Settings).">
                  <AccountPicker label="G/L Account" value={account} onChange={setAccount} disabled={ro} />
                </Section>
              </div>
            </div>
          </RecordTabs>
        </EmployeeFormLook>
      )}
    </div>
  );
}
