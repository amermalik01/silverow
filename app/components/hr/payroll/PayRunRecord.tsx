// app/components/hr/payroll/PayRunRecord.tsx
// One pay run: payslips, totals and the journal, with the Draft → Approved → Paid actions.

"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import AttachmentsTab from "@/app/components/shared/AttachmentsTab";
import NotesTab from "@/app/components/shared/NotesTab";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PayRunDetail, PayrollEmployeePage, PayrollOptions, PayslipSummary } from "@/types/hr/payroll";

import PayslipDialog from "./PayslipDialog";
import {
  ErrorNote,
  FigureRow,
  PAYROLL_API,
  RecordHeader,
  RecordTabs,
  RunStatusChip,
  Section,
  errorText,
  fetchData,
  frequencyLabel,
  inputClass,
  money,
  outlineButton,
  periodText,
  sendJson,
  shortDate,
  solidButton,
} from "./payrollUi";

type Tab = "payslips" | "summary" | "notes" | "attachments";

function AddEmployeesDialog({ runId, inRun, onClose, onAdded }: { runId: string; inRun: Set<string>; onClose: () => void; onAdded: () => void }) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const { data, error } = useSWR<PayrollEmployeePage, Error>(
    `${PAYROLL_API}/employees?pageSize=100&dir=asc&search=${encodeURIComponent(search)}`,
    fetchData<PayrollEmployeePage>,
    { keepPreviousData: true },
  );
  const rows = (data?.rows ?? []).filter((r) => !inRun.has(r.id) && r.status !== "inactive");

  const add = async () => {
    setSaving(true);
    try {
      await sendJson(`${PAYROLL_API}/runs/${runId}/payslips`, "POST", { employee_ids: [...picked] });
      toast.success(picked.size === 1 ? "Employee added" : `${picked.size} employees added`);
      onAdded();
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Could not add the employees"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Add employees to the run</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          For someone not added automatically (e.g. payroll is off for them, or another pay frequency).
        </DialogDescription>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or ID" className={inputClass} />
        <ErrorNote message={error?.message} />
        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-emerald-700"
                  checked={picked.has(r.id)}
                  onChange={(e) =>
                    setPicked((p) => {
                      const n = new Set(p);
                      if (e.target.checked) n.add(r.id);
                      else n.delete(r.id);
                      return n;
                    })
                  }
                />
                <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span>
                <span className="text-xs text-slate-500">
                  {r.employee_code} · {r.department_name ?? "No department"} · {frequencyLabel(r.pay_frequency)}
                  {!r.payroll_enabled && " · payroll off"}
                </span>
              </label>
            </li>
          ))}
          {data && rows.length === 0 && <li className="px-2 py-4 text-center text-sm text-slate-500">Nobody else to add.</li>}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={outlineButton}>
            Cancel
          </button>
          <button type="button" onClick={() => void add()} disabled={saving || !picked.size} className={solidButton}>
            Add {picked.size || ""}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PaidDialog({ runNo, onClose, onPaid }: { runNo: string; onClose: () => void; onPaid: (reference: string) => Promise<boolean> }) {
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">Mark {runNo} as paid?</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          After the net pay has gone out. The payslips then show in each employee&apos;s portal.
        </DialogDescription>
        <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Payment reference (BACS batch, optional)" className={inputClass} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={outlineButton}>
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              if (await onPaid(reference)) onClose();
              else setSaving(false);
            }}
            className={solidButton}
          >
            Mark as paid
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function PayRunRecord({ id }: { id: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const [tab, setTab] = useState<Tab>("payslips");
  const [openSlip, setOpenSlip] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);

  const { data, error, mutate } = useSWR<PayRunDetail, Error>(`${PAYROLL_API}/runs/${id}`, fetchData<PayRunDetail>);
  const { data: options } = useSWR<PayrollOptions, Error>(`${PAYROLL_API}/options`, fetchData<PayrollOptions>);
  const run = data?.run;
  const slips = useMemo(() => data?.payslips ?? [], [data]);
  const cur = run?.currency ?? "GBP";
  const draft = run?.status === "draft";
  const inRun = useMemo(() => new Set(slips.map((s) => s.employee_id)), [slips]);

  const act = async (action: string, done: string, body: object = {}): Promise<boolean> => {
    setBusy(true);
    try {
      const next = await sendJson<PayRunDetail>(`${PAYROLL_API}/runs/${id}/action`, "POST", { action, ...body });
      await mutate(next, { revalidate: false });
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(errorText(err, "Could not update the pay run"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!run) return;
    const warned = slips.filter((s) => s.warnings.length).length;
    if (
      !(await confirm({
        title: `Approve ${run.run_no}?`,
        description: `${run.employee_count} payslips, net pay ${money(run.total_net, cur)}. The payroll journal is posted on ${shortDate(run.pay_date)}.${
          warned ? ` ${warned} payslip(s) have warnings.` : ""
        }`,
        confirmLabel: "Approve and post",
        cancelLabel: "Go back",
        tone: warned ? "warning" : undefined,
      }))
    )
      return;
    await act("approve", `${run.run_no} approved and posted`);
  };

  const reopen = async () => {
    if (!run) return;
    if (
      !(await confirm({
        title: `Reopen ${run.run_no}?`,
        description: "A reversing journal is posted and the run goes back to draft so the figures can change.",
        confirmLabel: "Reopen",
        cancelLabel: "Go back",
        tone: "warning",
      }))
    )
      return;
    await act("reopen", `${run.run_no} is a draft again`);
  };

  const remove = async () => {
    if (!run) return;
    if (!(await confirm({ title: `Delete ${run.run_no}?`, description: "The draft run and its payslips are deleted.", confirmLabel: "Delete", tone: "danger" })))
      return;
    setBusy(true);
    try {
      await sendJson(`${PAYROLL_API}/runs/${id}`, "DELETE");
      toast.success(`${run.run_no} deleted`);
      router.push(`/${slug}/hr/payroll/runs`);
    } catch (err) {
      toast.error(errorText(err, "Could not delete the pay run"));
      setBusy(false);
    }
  };

  const removeSlip = async (s: PayslipSummary) => {
    if (!(await confirm({ title: `Take ${s.employee_name} off ${run?.run_no}?`, confirmLabel: "Take off", tone: "warning" }))) return;
    try {
      await sendJson(`${PAYROLL_API}/runs/${id}/payslips/${s.id}`, "DELETE");
      await mutate();
    } catch (err) {
      toast.error(errorText(err, "Could not take the payslip off"));
    }
  };

  const actions = run && (
    <>
      {draft && can("hr_payroll.approve") && (
        <button type="button" onClick={() => void approve()} disabled={busy || !slips.length} className={solidButton}>
          <Icon icon="tabler:circle-check" className="h-4 w-4" />
          Approve
        </button>
      )}
      {draft && can("hr_payroll.edit") && (
        <>
          <button type="button" onClick={() => void act("calculate", "Payslips recalculated")} disabled={busy} className={outlineButton}>
            <Icon icon="tabler:refresh" className="text-emerald-600" />
            Recalculate
          </button>
          <button type="button" onClick={() => setAdding(true)} disabled={busy} className={outlineButton}>
            <Icon icon="tabler:user-plus" className="text-emerald-600" />
            Add employees
          </button>
        </>
      )}
      {draft && can("hr_payroll.delete") && (
        <button type="button" onClick={() => void remove()} disabled={busy} className={outlineButton}>
          <Icon icon="tabler:trash" className="text-rose-600" />
          Delete
        </button>
      )}
      {run.status === "approved" && can("hr_payroll.post") && (
        <button type="button" onClick={() => setPaying(true)} disabled={busy} className={solidButton}>
          <Icon icon="tabler:cash" className="h-4 w-4" />
          Mark as paid
        </button>
      )}
      {run.status === "approved" && can("hr_payroll.approve") && (
        <button type="button" onClick={() => void reopen()} disabled={busy} className={outlineButton}>
          <Icon icon="tabler:arrow-back-up" className="text-emerald-600" />
          Reopen
        </button>
      )}
      {run.status === "paid" && can("hr_payroll.post") && (
        <button type="button" onClick={() => void act("unpay", `${run.run_no} is waiting to be paid again`)} disabled={busy} className={outlineButton}>
          <Icon icon="tabler:arrow-back-up" className="text-emerald-600" />
          Undo paid
        </button>
      )}
      <button type="button" onClick={() => router.push(`/${slug}/hr/payroll/runs`)} className={outlineButton}>
        Close
      </button>
    </>
  );

  const th = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
  const td = "px-3 py-2 text-sm tabular-nums text-slate-800 dark:text-slate-200";

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "HR" },
          { label: "Payroll", href: `/${slug}/hr/payroll` },
          { label: "Pay Runs", href: `/${slug}/hr/payroll/runs` },
          { label: run?.run_no ?? "Pay run" },
        ]}
      />
      <ErrorNote message={error?.message} />
      {run && (
        <RecordHeader
          icon="tabler:calendar-dollar"
          title={`${run.run_no} · ${periodText(run.period_start, run.period_end)}`}
          subtitle={
            <>
              <span>{frequencyLabel(run.pay_frequency)}</span>·<span>Pay date {shortDate(run.pay_date)}</span>·
              <span>
                Tax year {run.tax_year}, {run.pay_frequency === "weekly" ? "week" : "month"} {run.tax_period}
              </span>
              {run.journal_no && (
                <>
                  ·<span className="font-semibold text-emerald-800 dark:text-emerald-400">Journal {run.journal_no}</span>
                </>
              )}
            </>
          }
          chip={<RunStatusChip status={run.status} />}
          actions={actions}
          tiles={[
            { icon: "tabler:users", label: "Employees", value: String(run.employee_count), sub: run.warning_count ? `${run.warning_count} to check` : undefined },
            { icon: "tabler:coins", label: "Gross pay", value: money(run.total_gross, cur) },
            { icon: "tabler:cash", label: "Net pay", value: money(run.total_net, cur), sub: `tax ${money(run.total_tax, cur)} · NI ${money(run.total_employee_ni, cur)}` },
            {
              icon: "tabler:building-bank",
              label: "Employer cost",
              value: money(run.total_employer_cost, cur),
              sub: `employer NI ${money(run.total_employer_ni, cur)}`,
            },
          ]}
        />
      )}

      {run && (
        <EmployeeFormLook>
          <RecordTabs<Tab>
            tabs={[
              { id: "payslips", label: "Payslips", icon: "tabler:file-invoice", count: slips.length },
              { id: "summary", label: "Summary & Journal", icon: "tabler:report-money" },
              { id: "notes", label: "Notes", icon: "tabler:notes" },
              { id: "attachments", label: "Attachments", icon: "tabler:paperclip" },
            ]}
            active={tab}
            onChange={setTab}
          >
            {tab === "payslips" && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[960px]">
                  <thead className="bg-slate-50 dark:bg-slate-800/50">
                    <tr>
                      <th className={th}>Employee</th>
                      <th className={th}>Tax code</th>
                      <th className={`${th} text-right`}>Gross</th>
                      <th className={`${th} text-right`}>Tax</th>
                      <th className={`${th} text-right`}>NI</th>
                      <th className={`${th} text-right`}>Pension</th>
                      <th className={`${th} text-right`}>Loans</th>
                      <th className={`${th} text-right`}>Other</th>
                      <th className={`${th} text-right`}>Net pay</th>
                      <th className={`${th} text-right`}>Employer NI</th>
                      <th className={th} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {slips.map((s) => (
                      <tr key={s.id} className="hover:bg-emerald-50/40 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2">
                          <button type="button" onClick={() => setOpenSlip(s.id)} className="text-left">
                            <span className="block text-sm font-medium text-slate-900 hover:text-emerald-700 hover:underline dark:text-slate-100">
                              {s.employee_name}
                            </span>
                            <span className="text-xs text-slate-500">
                              {s.employee_code} · {s.department_name ?? "No department"}
                            </span>
                          </button>
                        </td>
                        <td className={td}>
                          {s.tax_code} <span className="text-xs text-slate-500">· {s.ni_category}</span>
                        </td>
                        <td className={`${td} text-right`}>{money(s.gross_pay, cur)}</td>
                        <td className={`${td} text-right`}>{money(s.income_tax, cur)}</td>
                        <td className={`${td} text-right`}>{money(s.employee_ni, cur)}</td>
                        <td className={`${td} text-right`}>{money(s.employee_pension, cur)}</td>
                        <td className={`${td} text-right`}>{money(s.student_loan, cur)}</td>
                        <td className={`${td} text-right`}>{money(s.other_deductions, cur)}</td>
                        <td className={`${td} text-right font-bold ${s.net_pay < 0 ? "text-rose-600" : ""}`}>{money(s.net_pay, cur)}</td>
                        <td className={`${td} text-right text-slate-500`}>{money(s.employer_ni, cur)}</td>
                        <td className="px-3 py-2">
                          <span className="flex items-center justify-end gap-1">
                            {s.warnings.length > 0 && (
                              <span title={s.warnings.join("\n")} className="text-amber-600">
                                <Icon icon="tabler:alert-triangle" />
                              </span>
                            )}
                            <button type="button" title="Open" onClick={() => setOpenSlip(s.id)} className="rounded-md p-1 text-slate-500 hover:bg-emerald-50 hover:text-emerald-800">
                              <Icon icon="tabler:eye" />
                            </button>
                            {draft && can("hr_payroll.edit") && (
                              <button type="button" title="Take off the run" onClick={() => void removeSlip(s)} className="rounded-md p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700">
                                <Icon icon="tabler:x" />
                              </button>
                            )}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {slips.length === 0 && (
                      <tr>
                        <td colSpan={11} className="px-3 py-10 text-center text-sm text-slate-500">
                          Nobody is on this run. Switch payroll on for your employees (Payroll › Employees), then Recalculate.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {slips.length > 0 && (
                    <tfoot className="bg-slate-50 font-semibold dark:bg-slate-800/50">
                      <tr>
                        <td className={td} colSpan={2}>
                          Total ({slips.length})
                        </td>
                        <td className={`${td} text-right`}>{money(run.total_gross, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_tax, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_employee_ni, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_employee_pension, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_student_loan, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_other_deductions, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_net, cur)}</td>
                        <td className={`${td} text-right`}>{money(run.total_employer_ni, cur)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {tab === "summary" && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <Section title="Pay" icon="tabler:coins">
                  <FigureRow label="Gross pay" value={money(run.total_gross, cur)} />
                  <FigureRow label="Income tax (PAYE)" value={money(run.total_tax, cur)} />
                  <FigureRow label="Employee NI" value={money(run.total_employee_ni, cur)} />
                  <FigureRow label="Employee pension" value={money(run.total_employee_pension, cur)} />
                  <FigureRow label="Student and postgraduate loans" value={money(run.total_student_loan, cur)} />
                  <FigureRow label="Other deductions" value={money(run.total_other_deductions, cur)} />
                  <FigureRow label="Net pay" value={money(run.total_net, cur)} strong />
                </Section>
                <Section title="Employer & HMRC" icon="tabler:building-bank">
                  <FigureRow label="Employer NI" value={money(run.total_employer_ni, cur)} />
                  <FigureRow label="Employer pension" value={money(run.total_employer_pension, cur)} />
                  <FigureRow label="Employer cost" value={money(run.total_employer_cost, cur)} strong />
                  <FigureRow
                    label="Due to HMRC (tax, NI, loans)"
                    value={money(run.total_tax + run.total_employee_ni + run.total_employer_ni + run.total_student_loan, cur)}
                    strong
                  />
                  <FigureRow label="Due to the pension provider" value={money(run.total_employee_pension + run.total_employer_pension, cur)} />
                </Section>
                <Section title="Journal & History" icon="tabler:history">
                  <FigureRow label="Payroll journal" value={run.journal_no ?? (draft ? "Posted when approved" : "—")} />
                  <FigureRow label="Created" value={`${shortDate(run.created_at?.slice(0, 10))}${run.created_by_name ? ` · ${run.created_by_name}` : ""}`} />
                  <FigureRow label="Last calculated" value={run.calculated_at ? shortDate(run.calculated_at.slice(0, 10)) : "—"} />
                  <FigureRow label="Approved" value={run.approved_at ? `${shortDate(run.approved_at.slice(0, 10))} · ${run.approved_by_name ?? ""}` : "—"} />
                  <FigureRow
                    label="Paid"
                    value={run.paid_at ? `${shortDate(run.paid_at.slice(0, 10))} · ${run.paid_by_name ?? ""}${run.payment_reference ? ` · ${run.payment_reference}` : ""}` : "—"}
                  />
                  {run.reversal_journal_id && <p className="text-xs text-slate-500">This run was reopened once: its earlier journal was reversed.</p>}
                </Section>
                <Section title="Notes" icon="tabler:notes">
                  <p className="text-sm text-slate-700 dark:text-slate-300">{run.notes || "No notes."}</p>
                </Section>
              </div>
            )}

            {tab === "notes" && <NotesTab module="pay_run" recordId={id} readonly={!can("hr_payroll.edit")} errors={{}} />}
            {tab === "attachments" && <AttachmentsTab module="pay_run" recordId={id} readonly={!can("hr_payroll.edit")} />}
          </RecordTabs>
        </EmployeeFormLook>
      )}

      {!run && !error && <div className="h-64 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />}

      {openSlip && run && (
        <PayslipDialog
          slug={slug}
          runId={id}
          payslipId={openSlip}
          editable={draft && can("hr_payroll.edit")}
          elements={options?.elements ?? []}
          onClose={() => setOpenSlip(null)}
          onSaved={() => void mutate()}
        />
      )}
      {adding && <AddEmployeesDialog runId={id} inRun={inRun} onClose={() => setAdding(false)} onAdded={() => void mutate()} />}
      {paying && run && <PaidDialog runNo={run.run_no} onClose={() => setPaying(false)} onPaid={(reference) => act("pay", `${run.run_no} marked as paid`, { reference })} />}
    </div>
  );
}
