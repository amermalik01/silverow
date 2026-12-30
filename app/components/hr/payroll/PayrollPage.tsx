// app/components/hr/payroll/PayrollPage.tsx
//
// Payroll (UK), one page, manual entry. Choose the period, enter (or import) each employee's
// figures from the payroll provider — gross salary, employee NI, PAYE tax, other deductions,
// employer NI and employer pension — and net pay is worked out. Then post one consolidated
// month-end journal, generate payslips (released to the Employee Portal) and email them.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { DatePicker } from "@/components/ui/date-picker";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import {
  PAYROLL_FIGURES,
  type PayFrequency,
  type PayrollEntry,
  type PayrollFigure,
  type PayrollImportResult,
  type PayrollPeriodDetail,
  type PayrollPeriodLookup,
} from "@/types/hr/payroll";

import AddEmployeesDialog from "./AddEmployeesDialog";
import PayrollSetupDialog from "./PayrollSetupDialog";
import { downloadTemplate, exportPeriod, parseProviderFile } from "./payrollFile";
import { ErrorNote, PAYROLL_API, errorText, fetchData, money, sendJson, shortDate } from "./payrollUi";

/* ------------------------------------------------------------------ look */

const card = "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11161D]";
const btn =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
const btnPrimary =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50";
const fieldLabel = "mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400";
const field =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
const cell =
  "h-8 w-28 rounded-md border border-slate-200 bg-white px-2 text-right text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-950";

const n2 = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = (n: number) => n2.format(n || 0);

/** Columns of the entries table: the employee's deductions, then net pay, then employer costs. */
const DEDUCTIONS: PayrollFigure[] = ["employee_ni", "income_tax", "other_deductions"];
const EMPLOYER: PayrollFigure[] = ["employer_ni", "employer_pension"];
const HEAD: Record<PayrollFigure, string> = {
  gross_pay: "Gross Salary",
  employee_ni: "Employee NI",
  income_tax: "PAYE Tax",
  other_deductions: "Other Deductions",
  employer_ni: "Employer NI",
  employer_pension: "Employer Pension",
};

type Figures = Record<PayrollFigure, string>;
type Dates = { start: string; end: string; pay: string };

const todayIso = () => format(new Date(), "yyyy-MM-dd");
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const toNumber = (s: string) => {
  const v = Number(String(s).replace(/[£,\s]/g, ""));
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
};
const monthTitle = (d: string) => format(parseISO(d), "MMMM yyyy");

/* ------------------------------------------------------------------ page */

export default function PayrollPage() {
  const { can, ready } = usePermissions();
  const canCreate = can("hr_payroll.create");
  const canEdit = can("hr_payroll.edit");
  const canDelete = can("hr_payroll.delete");
  const canPost = can("hr_payroll.approve");
  const canPayslips = can("hr_payroll.post");
  const confirm = useConfirm();

  const [frequency, setFrequency] = useState<PayFrequency>("monthly");
  const [anchor, setAnchor] = useState(monthStart(todayIso()));
  const [lookup, setLookup] = useState<PayrollPeriodLookup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [figures, setFigures] = useState<Record<string, Figures>>({});
  const [dates, setDates] = useState<Dates>({ start: "", end: "", pay: "" });
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<"entries" | "payslips">("entries");
  const [busy, setBusy] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newOptions, setNewOptions] = useState({ add_employees: true, copy_previous: false });
  const fileRef = useRef<HTMLInputElement>(null);

  const period = lookup?.period ?? null;
  const currency = lookup?.currency ?? "GBP";
  const isDraft = period?.status === "draft";
  const editable = Boolean(period && isDraft && canEdit);

  /* ---------------- load ---------------- */

  const applyPeriod = useCallback((p: PayrollPeriodDetail | null, fallback: PayrollPeriodLookup["defaults"] | null) => {
    setFigures(
      Object.fromEntries(
        (p?.entries ?? []).map((e) => [e.id, Object.fromEntries(PAYROLL_FIGURES.map((f) => [f, e[f] ? e[f].toFixed(2) : "0.00"])) as Figures]),
      ),
    );
    const src = p ? { start: p.period_start, end: p.period_end, pay: p.pay_date } : fallback ? { start: fallback.period_start, end: fallback.period_end, pay: fallback.pay_date } : null;
    if (src) setDates(src);
    setDirty(false);
    setSelected(new Set());
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchData<PayrollPeriodLookup>(`${PAYROLL_API}/periods?frequency=${frequency}&date=${anchor}`);
      setLookup(data);
      applyPeriod(data.period, data.defaults);
      setNewOptions((o) => ({ ...o, copy_previous: false }));
    } catch (e) {
      setError(errorText(e, "Could not load payroll."));
    } finally {
      setLoading(false);
    }
  }, [frequency, anchor, applyPeriod]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Shows a period returned by an action. */
  const show = (p: PayrollPeriodDetail) => {
    setLookup((cur) => (cur ? { ...cur, period: p } : cur));
    applyPeriod(p, null);
  };

  const leaveOk = async () =>
    !dirty ||
    (await confirm({
      title: "Discard unsaved figures?",
      description: "The figures you changed on this page haven't been saved.",
      confirmLabel: "Discard",
      tone: "danger",
    }));

  /* ---------------- live figures ---------------- */

  const rows = useMemo(() => {
    return (period?.entries ?? []).map((e) => {
      const f = figures[e.id];
      const v = Object.fromEntries(PAYROLL_FIGURES.map((k) => [k, f ? toNumber(f[k]) : e[k]])) as Record<PayrollFigure, number>;
      const valid = PAYROLL_FIGURES.every((k) => Number.isFinite(v[k]) && v[k] >= 0);
      const net = Math.round((v.gross_pay - v.employee_ni - v.income_tax - v.other_deductions - e.legacy_deductions) * 100) / 100;
      return { entry: e, v, valid, net };
    });
  }, [period, figures]);

  const totals = useMemo(() => {
    const sum = (k: PayrollFigure) => rows.reduce((s, r) => s + (Number.isFinite(r.v[k]) ? r.v[k] : 0), 0);
    const t = Object.fromEntries(PAYROLL_FIGURES.map((k) => [k, sum(k)])) as Record<PayrollFigure, number>;
    const legacy = rows.reduce((s, r) => s + r.entry.legacy_deductions, 0);
    const net = rows.reduce((s, r) => s + r.net, 0);
    return { ...t, deductions: t.employee_ni + t.income_tax + t.other_deductions + legacy, net, employer: t.employer_ni + t.employer_pension };
  }, [rows]);

  const invalid = rows.filter((r) => !r.valid).length;
  const negative = rows.filter((r) => r.valid && r.net < 0).length;

  const setFigure = (id: string, k: PayrollFigure, value: string) => {
    if (!/^[\d.,£\s]*$/.test(value)) return;
    setFigures((cur) => ({ ...cur, [id]: { ...cur[id], [k]: value } }));
    setDirty(true);
  };

  /* ---------------- actions ---------------- */

  const run = async (key: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await work();
    } catch (e) {
      const msg = errorText(e, "Something went wrong.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  };

  /** Saves the dates and figures; returns the saved period. */
  const saveNow = async (): Promise<PayrollPeriodDetail> => {
    if (!period) throw new Error("No payroll period.");
    if (invalid) throw new Error(`${invalid} employee(s) have an amount that isn't a valid number.`);
    const saved = await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods/${period.id}`, "PUT", {
      period_start: dates.start,
      period_end: dates.end,
      pay_date: dates.pay,
      notes: period.notes,
      entries: rows.map((r) => ({ id: r.entry.id, ...r.v })),
    });
    show(saved);
    return saved;
  };

  const save = () =>
    run("save", async () => {
      await saveNow();
      toast.success("Payroll figures saved.");
    });

  const startPeriod = () =>
    run("start", async () => {
      const created = await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods`, "POST", {
        pay_frequency: frequency,
        period_start: dates.start,
        period_end: dates.end,
        pay_date: dates.pay,
        ...newOptions,
      });
      show(created);
      toast.success(`${created.run_no} started with ${created.totals.employees} employee(s).`);
    });

  const addEmployees = async (ids: string[]) => {
    if (!period) return;
    if (dirty) await saveNow();
    show(await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods/${period.id}/entries`, "POST", { ids }));
    toast.success(`${ids.length} employee(s) added.`);
  };

  const removeSelected = () =>
    run("remove", async () => {
      if (!period || !selected.size) return;
      const ok = await confirm({
        title: `Remove ${selected.size} employee(s) from ${period.run_no}?`,
        description: "Their figures for this period are deleted. You can add them again.",
        confirmLabel: "Remove",
        tone: "danger",
      });
      if (!ok) return;
      if (dirty) await saveNow();
      show(await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods/${period.id}/entries`, "DELETE", { ids: [...selected] }));
    });

  const importFile = (file: File) =>
    run("import", async () => {
      if (!period) throw new Error("Start the payroll period first.");
      const parsed = await parseProviderFile(file);
      if (!parsed.rows.length) throw new Error(parsed.problems[0] ?? "No rows to import were found in the file.");
      const ok = await confirm({
        title: `Import ${parsed.rows.length} row(s)?`,
        description: (
          <span className="block space-y-1">
            <span className="block">Columns found: {parsed.columns.join(", ")}.</span>
            <span className="block">Employees are matched by employee number; figures in the file replace the ones on the page.</span>
            {parsed.problems.length > 0 && <span className="block text-amber-700">{parsed.problems.slice(0, 3).join(" ")}</span>}
          </span>
        ),
        confirmLabel: "Import",
      });
      if (!ok) return;
      if (dirty) await saveNow();
      const res = await sendJson<PayrollImportResult & { period: PayrollPeriodDetail }>(`${PAYROLL_API}/periods/${period.id}/import`, "POST", {
        rows: parsed.rows,
      });
      show(res.period);
      toast.success(`Imported: ${res.updated} updated${res.added ? `, ${res.added} added` : ""}.`);
      if (res.unmatched.length) toast.warning(`Not found: ${res.unmatched.slice(0, 8).join(", ")}${res.unmatched.length > 8 ? "…" : ""}`);
    });

  const postJournal = () =>
    run("post", async () => {
      if (!period) return;
      if (negative) throw new Error(`${negative} employee(s) have a net pay below zero.`);
      const current = dirty ? await saveNow() : period;
      if (current.journal.missing.length) {
        setSetupOpen(true);
        throw new Error(`Link these accounts in Payroll Setup first: ${current.journal.missing.join(", ")}.`);
      }
      const ok = await confirm({
        title: `Post ${current.run_no} to the General Journal?`,
        description: `One journal dated ${shortDate(current.pay_date)}: gross pay ${money(current.totals.gross_pay, currency)}, employer costs ${money(
          current.totals.employer_cost,
          currency,
        )}, net pay ${money(current.totals.net_pay, currency)}. The figures are locked once posted.`,
        confirmLabel: "Post Journal",
      });
      if (!ok) return;
      const posted = await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods/${period.id}/post`, "POST");
      show(posted);
      toast.success(`${posted.run_no} posted as journal ${posted.journal_no ?? ""}.`);
    });

  const reverse = () =>
    run("reverse", async () => {
      if (!period) return;
      const ok = await confirm({
        title: `Reverse ${period.run_no}?`,
        description: `A reversing journal is posted for ${period.journal_no ?? "the payroll journal"} and the figures can be changed again. Its payslips are taken out of the Employee Portal until they are generated again.`,
        confirmLabel: "Reverse Posting",
        tone: "warning",
      });
      if (!ok) return;
      show(await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods/${period.id}/reverse`, "POST"));
      toast.success("Posting reversed.");
    });

  const generate = () =>
    run("generate", async () => {
      if (!period) return;
      const res = await sendJson<{ period: PayrollPeriodDetail }>(`${PAYROLL_API}/periods/${period.id}/payslips`, "POST", { action: "generate" });
      show(res.period);
      toast.success(`${res.period.totals.employees} payslip(s) generated and available in the Employee Portal.`);
    });

  const email = (entries: PayrollEntry[] | null) =>
    run("email", async () => {
      if (!period) return;
      const list = entries ?? period.entries;
      const withEmail = list.filter((e) => e.email).length;
      const ok = await confirm({
        title: entries?.length === 1 ? `Email ${entries[0].employee_name} their payslip?` : `Email ${withEmail} payslip(s)?`,
        description:
          withEmail < list.length
            ? `${list.length - withEmail} employee(s) have no email address and are skipped. Each employee gets their own PDF.`
            : "Each employee gets their own payslip as a PDF.",
        confirmLabel: "Send",
      });
      if (!ok) return;
      const res = await sendJson<{ sent: number; skipped: string[]; failed: string[]; period: PayrollPeriodDetail }>(
        `${PAYROLL_API}/periods/${period.id}/payslips`,
        "POST",
        { action: "email", ids: entries ? entries.map((e) => e.id) : undefined },
      );
      show(res.period);
      toast.success(`${res.sent} payslip(s) emailed.`);
      if (res.failed.length) toast.error(`Could not email: ${res.failed.join(", ")}`);
    });

  const deletePeriod = () =>
    run("delete", async () => {
      if (!period) return;
      const ok = await confirm({
        title: `Delete ${period.run_no}?`,
        description: "The period and every employee's figures in it are deleted.",
        confirmLabel: "Delete",
        tone: "danger",
      });
      if (!ok) return;
      await sendJson(`${PAYROLL_API}/periods/${period.id}`, "DELETE");
      toast.success(`${period.run_no} deleted.`);
      await load();
    });

  const openPayslip = (id: string, download = false) => {
    window.open(`${PAYROLL_API}/payslips/${id}/pdf${download ? "?download=1" : ""}`, "_blank", "noopener");
  };

  const changeAnchor = async (value: string) => {
    if (!value || !(await leaveOk())) return;
    setAnchor(frequency === "monthly" ? monthStart(value) : value);
  };

  const changeFrequency = async (f: PayFrequency) => {
    if (f === frequency || !(await leaveOk())) return;
    setFrequency(f);
    setAnchor(f === "monthly" ? monthStart(anchor) : anchor);
  };

  /* ---------------- render ---------------- */

  const allSelected = rows.length > 0 && selected.size === rows.length;
  const generated = Boolean(period?.payslips_generated_at);
  const journal = period?.journal;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR" }, { label: "Payroll" }]} />

      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:users" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Payroll (UK)</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Record monthly payroll, generate payslips and post salary costs to the general ledger.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} onClick={() => setSetupOpen(true)}>
            <Icon icon="tabler:settings" />
            Payroll Setup
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={btn} disabled={!editable || Boolean(busy)}>
                <Icon icon="tabler:upload" />
                Import
                <Icon icon="tabler:chevron-down" className="text-xs" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => fileRef.current?.click()}>
                <Icon icon="tabler:file-spreadsheet" className="mr-2" />
                Import figures (CSV / Excel)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => downloadTemplate(period)}>
                <Icon icon="tabler:download" className="mr-2" />
                Download import template
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={btn} disabled={!period?.entries.length}>
                <Icon icon="tabler:download" />
                Export
                <Icon icon="tabler:chevron-down" className="text-xs" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => period && exportPeriod(period, "xlsx")}>Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => period && exportPeriod(period, "csv")}>CSV</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void importFile(f);
            }}
          />
        </div>
      </div>

      <ErrorNote message={error} />

      {/* Period + summary */}
      <div className={`${card} grid grid-cols-1 gap-5 p-4 xl:grid-cols-12`}>
        <div className="xl:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Payroll Period</h2>
            {period && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  isDraft ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                }`}
              >
                <Icon icon={isDraft ? "tabler:pencil" : "tabler:circle-check"} />
                {period.run_no} · {isDraft ? "Draft" : "Posted"}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className={fieldLabel}>Pay Frequency</label>
              <select className={field} value={frequency} onChange={(e) => void changeFrequency(e.target.value as PayFrequency)}>
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <div>
              <label className={fieldLabel}>{frequency === "monthly" ? "Month" : "Week starting"}</label>
              {frequency === "monthly" ? (
                <input type="month" className={field} value={anchor.slice(0, 7)} onChange={(e) => void changeAnchor(e.target.value ? `${e.target.value}-01` : "")} />
              ) : (
                <DatePicker value={parseISO(anchor)} onChange={(d) => d && void changeAnchor(format(d, "yyyy-MM-dd"))} containerClassName="text-sm" />
              )}
            </div>
            <div className="col-span-2 sm:col-span-2">
              <label className={fieldLabel}>Recent periods</label>
              <select
                className={field}
                value=""
                onChange={(e) => {
                  const p = lookup?.recent.find((r) => r.id === e.target.value);
                  if (!p) return;
                  void (async () => {
                    if (!(await leaveOk())) return;
                    setFrequency(p.pay_frequency);
                    setAnchor(p.pay_frequency === "monthly" ? monthStart(p.period_start) : p.period_start);
                  })();
                }}
              >
                <option value="">Go to a period…</option>
                {(lookup?.recent ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.run_no} · {shortDate(r.period_start)} – {shortDate(r.period_end)} · {r.status === "draft" ? "Draft" : "Posted"}
                  </option>
                ))}
              </select>
            </div>
            {(["start", "end", "pay"] as const).map((k) => (
              <div key={k} className={k === "pay" ? "col-span-2 sm:col-span-2" : ""}>
                <label className={fieldLabel}>
                  {k === "start" ? "Pay Period Start" : k === "end" ? "Pay Period End" : "Pay Date"} <span className="text-rose-500">*</span>
                </label>
                <DatePicker
                  value={dates[k] ? parseISO(dates[k]) : undefined}
                  disabled={Boolean(period) && !editable}
                  onChange={(d) => {
                    setDates((cur) => ({ ...cur, [k]: d ? format(d, "yyyy-MM-dd") : "" }));
                    if (period) setDirty(true);
                  }}
                  containerClassName="text-sm"
                />
              </div>
            ))}
          </div>
          {period && isDraft && canDelete && (
            <button type="button" onClick={() => void deletePeriod()} className="mt-3 text-xs font-medium text-rose-700 hover:underline">
              Delete this period
            </button>
          )}
        </div>

        <div className="xl:col-span-7">
          <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-slate-100">Payroll Summary</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Employees", value: String(rows.length), icon: "tabler:user", tone: "" },
              { label: "Gross Pay", value: money(totals.gross_pay, currency), icon: "tabler:coins", tone: "" },
              { label: "Deductions", value: money(totals.deductions, currency), icon: "tabler:file-minus", tone: "" },
              { label: "Net Pay", value: money(totals.net, currency), icon: "tabler:wallet", tone: "net" },
            ].map((k) => (
              <div
                key={k.label}
                className={`flex items-center gap-3 rounded-xl border p-3 ${
                  k.tone ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30" : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <Icon icon={k.icon} className="shrink-0 text-2xl text-emerald-700 dark:text-emerald-400" />
                <div className="min-w-0">
                  <p className="text-xs text-slate-600 dark:text-slate-400">{k.label}</p>
                  <p className="truncate text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{k.value}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Employer costs {money(totals.employer, currency)} (NI {money(totals.employer_ni, currency)}, pension {money(totals.employer_pension, currency)}) · Total
            payroll cost <span className="font-semibold text-slate-700 dark:text-slate-300">{money(totals.gross_pay + totals.employer, currency)}</span>
          </p>
        </div>
      </div>

      {/* No period yet */}
      {!loading && !period && (
        <div className={`${card} flex flex-col items-center gap-3 px-6 py-10 text-center`}>
          <Icon icon="tabler:calendar-plus" className="text-4xl text-emerald-700" />
          <div>
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
              No payroll for {frequency === "monthly" ? monthTitle(anchor) : `the week starting ${shortDate(anchor)}`} yet
            </p>
            <p className="mt-1 text-sm text-slate-500">Check the dates above, then start the period and enter the figures from your payroll provider.</p>
          </div>
          <div className="flex flex-col items-start gap-1.5 text-sm text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-emerald-700"
                checked={newOptions.add_employees}
                onChange={(e) => setNewOptions((o) => ({ ...o, add_employees: e.target.checked, copy_previous: e.target.checked && o.copy_previous }))}
              />
              Add every active employee
            </label>
            {lookup?.previous && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-emerald-700"
                  checked={newOptions.copy_previous}
                  disabled={!newOptions.add_employees}
                  onChange={(e) => setNewOptions((o) => ({ ...o, copy_previous: e.target.checked }))}
                />
                Copy figures from {lookup.previous.run_no} ({shortDate(lookup.previous.period_start)} – {shortDate(lookup.previous.period_end)})
              </label>
            )}
          </div>
          <button type="button" className={btnPrimary} disabled={!ready || !canCreate || busy === "start" || !dates.start || !dates.end || !dates.pay} onClick={() => void startPeriod()}>
            <Icon icon={busy === "start" ? "tabler:loader-2" : "tabler:player-play"} className={busy === "start" ? "animate-spin" : ""} />
            Start Payroll Period
          </button>
          {ready && !canCreate && <p className="text-xs text-slate-500">You don&apos;t have permission to start payroll periods.</p>}
        </div>
      )}

      {loading && !period && <div className={`${card} px-6 py-12 text-center text-sm text-slate-500`}>Loading payroll…</div>}

      {period && (
        <>
          {/* Tabs + table */}
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 dark:border-slate-800">
              <div className="flex gap-4" role="tablist">
                {(
                  [
                    ["entries", "Payroll Entries"],
                    ["payslips", `Payslips (${period.entries.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={`-mb-px border-b-2 py-3 text-sm font-semibold ${
                      tab === id ? "border-emerald-700 text-emerald-800 dark:text-emerald-400" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === "entries" && (
                <div className="flex flex-wrap items-center gap-2 py-2">
                  {dirty && <span className="text-xs font-medium text-amber-700">Unsaved changes</span>}
                  {editable && (
                    <button type="button" className={btnPrimary} disabled={!dirty || busy === "save"} onClick={() => void save()}>
                      <Icon icon={busy === "save" ? "tabler:loader-2" : "tabler:device-floppy"} className={busy === "save" ? "animate-spin" : ""} />
                      Save
                    </button>
                  )}
                  {isDraft && canCreate && (
                    <button type="button" className={btn} onClick={() => setAddOpen(true)}>
                      <Icon icon="tabler:plus" />
                      Add Employee
                    </button>
                  )}
                  {isDraft && canDelete && (
                    <button type="button" className={btn} disabled={!selected.size || Boolean(busy)} onClick={() => void removeSelected()}>
                      <Icon icon="tabler:trash" />
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>

            {tab === "entries" ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                    <tr>
                      <th className="w-10 px-4 py-2.5">
                        {isDraft && (
                          <input
                            type="checkbox"
                            aria-label="Select all"
                            className="h-4 w-4 accent-emerald-700"
                            checked={allSelected}
                            onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.entry.id)))}
                          />
                        )}
                      </th>
                      <th className="px-3 py-2.5">Emp. No.</th>
                      <th className="px-3 py-2.5">Employee Name</th>
                      <th className="px-3 py-2.5 text-right">Gross Salary (£)</th>
                      {DEDUCTIONS.map((k) => (
                        <th key={k} className="px-3 py-2.5 text-right">
                          {HEAD[k]} (£)
                        </th>
                      ))}
                      <th className="bg-emerald-50/70 px-3 py-2.5 text-right text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">Net Pay (£)</th>
                      {EMPLOYER.map((k) => (
                        <th key={k} className="px-3 py-2.5 text-right" title="Paid by the employer, not deducted from pay">
                          {HEAD[k]} (£)
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                          No employees in this period yet. Use Add Employee or Import.
                        </td>
                      </tr>
                    )}
                    {rows.map(({ entry: e, net, valid }) => (
                      <tr key={e.id} className={selected.has(e.id) ? "bg-emerald-50/40 dark:bg-emerald-950/10" : ""}>
                        <td className="px-4 py-1.5">
                          {isDraft && (
                            <input
                              type="checkbox"
                              aria-label={`Select ${e.employee_name}`}
                              className="h-4 w-4 accent-emerald-700"
                              checked={selected.has(e.id)}
                              onChange={() =>
                                setSelected((cur) => {
                                  const next = new Set(cur);
                                  if (next.has(e.id)) next.delete(e.id);
                                  else next.add(e.id);
                                  return next;
                                })
                              }
                            />
                          )}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-xs text-slate-600">{e.employee_code ?? "—"}</td>
                        <td className="px-3 py-1.5">
                          <span className="block font-medium text-slate-900 dark:text-slate-100">{e.employee_name}</span>
                          {e.department_name && <span className="block text-xs text-slate-500">{e.department_name}</span>}
                        </td>
                        {(["gross_pay", ...DEDUCTIONS] as PayrollFigure[]).map((k) => (
                          <td key={k} className="px-3 py-1.5 text-right">
                            {editable ? (
                              <input
                                className={`${cell} ${!valid && !Number.isFinite(toNumber(figures[e.id]?.[k] ?? "")) ? "border-rose-400" : ""}`}
                                inputMode="decimal"
                                aria-label={`${HEAD[k]} for ${e.employee_name}`}
                                value={figures[e.id]?.[k] ?? ""}
                                onChange={(ev) => setFigure(e.id, k, ev.target.value)}
                                onFocus={(ev) => ev.target.select()}
                              />
                            ) : (
                              <span className="tabular-nums">{fmt(e[k])}</span>
                            )}
                          </td>
                        ))}
                        <td
                          className={`bg-emerald-50/70 px-3 py-1.5 text-right font-semibold tabular-nums dark:bg-emerald-950/30 ${
                            net < 0 ? "text-rose-700" : "text-emerald-900 dark:text-emerald-300"
                          }`}
                          title={e.legacy_deductions ? `Includes ${fmt(e.legacy_deductions)} of pension and loan deductions` : undefined}
                        >
                          {valid ? fmt(net) : "—"}
                        </td>
                        {EMPLOYER.map((k) => (
                          <td key={k} className="px-3 py-1.5 text-right">
                            {editable ? (
                              <input
                                className={cell}
                                inputMode="decimal"
                                aria-label={`${HEAD[k]} for ${e.employee_name}`}
                                value={figures[e.id]?.[k] ?? ""}
                                onChange={(ev) => setFigure(e.id, k, ev.target.value)}
                                onFocus={(ev) => ev.target.select()}
                              />
                            ) : (
                              <span className="tabular-nums text-slate-600">{fmt(e[k])}</span>
                            )}
                          </td>
                        ))}
                        <td className="px-3 py-1.5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              title={dirty ? "Save first to see the payslip" : "View payslip"}
                              disabled={dirty}
                              onClick={() => openPayslip(e.id)}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
                            >
                              <Icon icon="tabler:file-text" />
                            </button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button type="button" aria-label="More" className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Icon icon="tabler:dots" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem disabled={dirty} onSelect={() => openPayslip(e.id, true)}>
                                  <Icon icon="tabler:download" className="mr-2" />
                                  Download payslip
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!generated || !canPayslips || !e.email} onSelect={() => void email([e])}>
                                  <Icon icon="tabler:mail" className="mr-2" />
                                  {e.email ? "Email payslip" : "No email address"}
                                </DropdownMenuItem>
                                {isDraft && canDelete && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-rose-700"
                                      onSelect={() => {
                                        setSelected(new Set([e.id]));
                                        void (async () => {
                                          const ok = await confirm({
                                            title: `Remove ${e.employee_name} from ${period.run_no}?`,
                                            confirmLabel: "Remove",
                                            tone: "danger",
                                          });
                                          if (!ok) return;
                                          await run("remove", async () => {
                                            if (dirty) await saveNow();
                                            show(await sendJson<PayrollPeriodDetail>(`${PAYROLL_API}/periods/${period.id}/entries`, "DELETE", { ids: [e.id] }));
                                          });
                                        })();
                                      }}
                                    >
                                      <Icon icon="tabler:trash" className="mr-2" />
                                      Remove from period
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {rows.length > 0 && (
                    <tfoot>
                      <tr className="bg-emerald-50/80 text-sm font-bold text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-200">
                        <td className="px-4 py-2.5" colSpan={3}>
                          Total ({rows.length} Employee{rows.length === 1 ? "" : "s"})
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(totals.gross_pay, currency)}</td>
                        {DEDUCTIONS.map((k) => (
                          <td key={k} className="px-3 py-2.5 text-right tabular-nums">
                            {money(totals[k], currency)}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(totals.net, currency)}</td>
                        {EMPLOYER.map((k) => (
                          <td key={k} className="px-3 py-2.5 text-right tabular-nums">
                            {money(totals[k], currency)}
                          </td>
                        ))}
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
                {(invalid > 0 || negative > 0) && (
                  <p className="border-t border-slate-100 px-4 py-2 text-xs text-rose-700 dark:border-slate-800">
                    {invalid > 0 && `${invalid} employee(s) have an amount that isn't a valid number. `}
                    {negative > 0 && `${negative} employee(s) have a net pay below zero.`}
                  </p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5">Emp. No.</th>
                      <th className="px-3 py-2.5">Employee Name</th>
                      <th className="px-3 py-2.5">Email</th>
                      <th className="px-3 py-2.5 text-right">Net Pay</th>
                      <th className="px-3 py-2.5">Employee Portal</th>
                      <th className="px-3 py-2.5">Emailed</th>
                      <th className="px-3 py-2.5 text-right">Payslip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {period.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="px-4 py-2 font-mono text-xs text-slate-600">{e.employee_code ?? "—"}</td>
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{e.employee_name}</td>
                        <td className="px-3 py-2 text-slate-600">{e.email ?? <span className="text-amber-700">No email</span>}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(e.net_pay, currency)}</td>
                        <td className="px-3 py-2">
                          {generated ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                              <Icon icon="tabler:circle-check" /> Available
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500">Not generated</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600">{e.emailed_at ? shortDate(e.emailed_at.slice(0, 10)) : "—"}</td>
                        <td className="px-3 py-2">
                          <div className="flex justify-end gap-1">
                            <button type="button" className={`${btn} h-7 px-2 text-xs`} disabled={dirty} onClick={() => openPayslip(e.id)}>
                              <Icon icon="tabler:eye" /> View
                            </button>
                            <button type="button" className={`${btn} h-7 px-2 text-xs`} disabled={dirty} onClick={() => openPayslip(e.id, true)}>
                              <Icon icon="tabler:download" /> PDF
                            </button>
                            <button
                              type="button"
                              className={`${btn} h-7 px-2 text-xs`}
                              disabled={!generated || !canPayslips || !e.email || Boolean(busy)}
                              onClick={() => void email([e])}
                            >
                              <Icon icon="tabler:mail" /> Email
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* G/L posting + payslips */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className={card}>
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <Icon icon="tabler:book-2" className="text-xl text-emerald-700" />
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">General Ledger Posting (Month End)</h2>
              </div>
              <div className="p-4">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs font-semibold text-slate-600">
                    <tr className="border-b border-slate-200 dark:border-slate-700">
                      <th className="py-1.5 pr-2">GL Account</th>
                      <th className="py-1.5 pr-2">Account Name</th>
                      <th className="py-1.5 text-right">Amount (£)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(journal?.lines ?? []).map((l) => (
                      <tr key={l.key}>
                        <td className="py-1.5 pr-2 font-mono text-xs">{l.account?.code ?? <span className="font-sans text-amber-700">Not linked</span>}</td>
                        <td className="py-1.5 pr-2">
                          <span className="block text-slate-900 dark:text-slate-100">{l.account?.name ?? l.label}</span>
                          {l.account && l.account.name !== l.label && <span className="block text-[11px] text-slate-500">{l.label}</span>}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{l.amount < 0 ? `(${fmt(-l.amount)})` : fmt(l.amount)}</td>
                      </tr>
                    ))}
                    {!journal?.lines.length && (
                      <tr>
                        <td colSpan={3} className="py-6 text-center text-slate-500">
                          Enter the figures to preview the journal.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {dirty && <p className="mt-2 text-xs text-amber-700">Save to update the preview with your changes.</p>}
                <div className="mt-3 text-xs">
                  {period.status !== "draft" ? (
                    <p className="flex items-center gap-1.5 font-medium text-emerald-800">
                      <Icon icon="tabler:circle-check" />
                      Posted as journal {period.journal_no ?? "—"} on {shortDate(period.pay_date)}
                      {period.posted_by_name ? ` by ${period.posted_by_name}` : ""}.
                    </p>
                  ) : journal?.missing.length ? (
                    <p className="flex items-start gap-1.5 text-amber-800">
                      <Icon icon="tabler:alert-triangle" className="mt-0.5 shrink-0" />
                      <span>
                        Link in{" "}
                        <button type="button" className="font-semibold underline" onClick={() => setSetupOpen(true)}>
                          Payroll Setup
                        </button>
                        : {journal.missing.join(", ")}.
                      </span>
                    </p>
                  ) : journal?.lines.length ? (
                    <p className="flex items-center gap-1.5 text-emerald-800">
                      <Icon icon="tabler:circle-check" />
                      GL accounts are linked in Payroll Setup.
                    </p>
                  ) : null}
                </div>
              </div>
            </section>

            <div className="flex flex-col gap-4">
              <section className={`${card} p-4`}>
                <div className="flex items-center gap-2">
                  <Icon icon="tabler:file-text" className="text-xl text-emerald-700" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Payslips</h2>
                </div>
                <p className="mt-1 text-sm text-slate-500">
                  {generated
                    ? `Generated ${shortDate(period.payslips_generated_at?.slice(0, 10))}: each employee can see theirs in the Employee Portal.${
                        period.payslips_emailed_at ? ` Last emailed ${shortDate(period.payslips_emailed_at.slice(0, 10))}.` : ""
                      }`
                    : isDraft
                      ? "Post the payroll first, then generate payslips for this period."
                      : "Generate the payslips to make them available in each employee's portal."}
                </p>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={isDraft || !canPayslips || Boolean(busy) || !period.entries.length}
                    title={isDraft ? "Post to the General Journal first" : undefined}
                    onClick={() => void generate()}
                  >
                    <Icon icon={busy === "generate" ? "tabler:loader-2" : "tabler:printer"} className={busy === "generate" ? "animate-spin" : ""} />
                    {generated ? "Regenerate" : "Generate Payslips"} ({period.entries.length})
                  </button>
                  <button type="button" className={btn} onClick={() => setTab("payslips")}>
                    <Icon icon="tabler:eye" />
                    View Payslips
                  </button>
                  <button type="button" className={btn} disabled={!generated || !canPayslips || Boolean(busy)} onClick={() => void email(null)}>
                    <Icon icon={busy === "email" ? "tabler:loader-2" : "tabler:mail"} className={busy === "email" ? "animate-spin" : ""} />
                    Email Payslips
                  </button>
                </div>
              </section>

              <div className="mt-auto flex flex-wrap items-center justify-end gap-2">
                {isDraft ? (
                  <button
                    type="button"
                    className={`${btnPrimary} h-11 px-6 text-base`}
                    disabled={!canPost || Boolean(busy) || !rows.length || invalid > 0 || negative > 0}
                    onClick={() => void postJournal()}
                  >
                    <Icon icon={busy === "post" ? "tabler:loader-2" : "tabler:file-check"} className={busy === "post" ? "animate-spin" : ""} />
                    Post to General Journal
                  </button>
                ) : (
                  <button type="button" className={`${btn} h-11 px-5`} disabled={!canPost || Boolean(busy)} onClick={() => void reverse()}>
                    <Icon icon={busy === "reverse" ? "tabler:loader-2" : "tabler:arrow-back-up"} className={busy === "reverse" ? "animate-spin" : ""} />
                    Reverse Posting
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <PayrollSetupDialog
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        onSaved={() => (dirty ? toast.info("Payroll Setup saved. Save your figures to refresh the journal preview.") : void load())}
        canEdit={canEdit}
      />
      {period && <AddEmployeesDialog open={addOpen} periodId={period.id} onClose={() => setAddOpen(false)} onAdd={addEmployees} />}
    </div>
  );
}
