// lib/services/hr/payroll/payroll-period.service.ts
//
// UK payroll, manual entry. A payroll period (stored as a pay run, hr_pay_runs) holds one
// entry per employee (hr_payslips) with the figures from the payroll provider: gross salary,
// employee NI, PAYE tax, other deductions, employer NI and employer pension. Net pay is
// gross − employee NI − PAYE − other deductions. Nothing works out PAYE or NI.
//
//   draft ──Post to General Journal──▶ approved ("Posted": one consolidated journal)
//         ◀──────── Reverse ──────────  (reversing journal; payslips withdrawn from the portal)
//
// Generating payslips releases them to each employee's portal; they can also be emailed as PDFs.
// Every statement filters by the company; period numbers come from the company's own series.

import type { PoolClient } from "pg";
import { z } from "zod";

import { pool } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import {
  PAYROLL_FIGURES,
  type PayFrequency,
  type PayrollEmployeeOption,
  type PayrollEntry,
  type PayrollFigure,
  type PayrollImportResult,
  type PayrollPeriod,
  type PayrollPeriodDetail,
  type PayrollPeriodLookup,
  type PayrollPeriodSummary,
  type PayrollTotals,
} from "@/types/hr/payroll";

import { EMPLOYEE_NAME, withTransaction } from "../hr-scope";
import {
  PayrollError,
  addDays,
  assertCompanyWide,
  companyCurrency,
  monthlyPeriod,
  num,
  round2,
  taxYearOf,
  type Db,
} from "./payroll-common";
import { journalPreview, postPayrollJournal, reversePayrollJournal, type JournalTotals } from "./payroll-gl";
import { PayrollSettingsService } from "./payroll-settings.service";

/* ---------------------------------------------------------------- validation */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.");
const money = z.coerce
  .number({ message: "Enter an amount." })
  .min(0, "Amounts can't be negative.")
  .max(10_000_000, "That amount is too large.")
  .transform(round2);
const figures = Object.fromEntries(PAYROLL_FIGURES.map((f) => [f, money.optional()])) as Record<PayrollFigure, z.ZodOptional<typeof money>>;

export const periodCreateSchema = z.object({
  pay_frequency: z.enum(["monthly", "weekly"]),
  period_start: day,
  period_end: day,
  pay_date: day,
  notes: z.string().trim().max(500).optional().nullable(),
  /** Add every active employee (default) */
  add_employees: z.boolean().default(true),
  /** Copy each employee's figures from the previous period of the same frequency */
  copy_previous: z.boolean().default(false),
});

export const periodSaveSchema = z.object({
  period_start: day,
  period_end: day,
  pay_date: day,
  notes: z.string().trim().max(500).optional().nullable(),
  entries: z.array(z.object({ id: z.string().uuid(), ...figures })).max(2000).default([]),
});

export const importSchema = z.object({
  rows: z
    .array(z.object({ employee_code: z.string().trim().min(1).max(60), ...figures }))
    .min(1, "The file has no rows to import.")
    .max(2000),
});

export const idListSchema = z.object({ ids: z.array(z.string().uuid()).min(1, "Choose at least one employee.").max(2000) });

/* ---------------------------------------------------------------- reading */

const RUN_SELECT = `
  SELECT r.id::text AS id, r.run_no, r.pay_frequency,
         to_char(r.period_start, 'YYYY-MM-DD') AS period_start, to_char(r.period_end, 'YYYY-MM-DD') AS period_end,
         to_char(r.pay_date, 'YYYY-MM-DD') AS pay_date, r.tax_year, r.tax_period, r.status, r.notes,
         r.journal_id::text AS journal_id, je.entry_no AS journal_no, r.approved_at AS posted_at, ua.name AS posted_by_name,
         r.payslips_generated_at, r.payslips_emailed_at, r.currency
    FROM hr_pay_runs r
    LEFT JOIN journal_entries je ON je.id = r.journal_id
    LEFT JOIN users ua ON ua.id = r.approved_by`;

const ENTRY_SELECT = `
  SELECT p.id::text AS id, p.employee_id::text AS employee_id, p.employee_code, p.employee_name, p.department_name, p.job_title,
         COALESCE(NULLIF(p.employee_email, ''), e.email) AS email,
         p.gross_pay, p.employee_ni, p.income_tax, p.other_deductions, p.employer_ni, p.employer_pension, p.net_pay,
         (p.employee_pension + p.student_loan + p.postgrad_loan_deduction) AS legacy_deductions,
         p.employee_pension, (p.student_loan + p.postgrad_loan_deduction) AS loans, p.notes, p.emailed_at
    FROM hr_payslips p
    LEFT JOIN employees e ON e.id = p.employee_id AND e.company_id = p.company_id`;

type RunRow = PayrollPeriod & { tax_period: number };

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function toPeriod(r: Record<string, unknown>): PayrollPeriod {
  return {
    ...(r as unknown as PayrollPeriod),
    tax_period: Number(r.tax_period) || 0,
    posted_at: iso(r.posted_at),
    payslips_generated_at: iso(r.payslips_generated_at),
    payslips_emailed_at: iso(r.payslips_emailed_at),
    currency: String(r.currency || "GBP"),
  };
}

type EntryRow = PayrollEntry & { employee_pension: number; loans: number };

function toEntry(r: Record<string, unknown>): EntryRow {
  const out = { ...r } as Record<string, unknown>;
  for (const k of [...PAYROLL_FIGURES, "net_pay", "legacy_deductions", "employee_pension", "loans"]) out[k] = num(r[k]);
  out.emailed_at = iso(r.emailed_at);
  return out as unknown as EntryRow;
}

function totalsOf(entries: EntryRow[]): PayrollTotals & { employee_pension: number; loans: number } {
  const sum = (k: keyof EntryRow) => round2(entries.reduce((s, e) => s + num(e[k]), 0));
  const t = {
    employees: entries.length,
    gross_pay: sum("gross_pay"),
    employee_ni: sum("employee_ni"),
    income_tax: sum("income_tax"),
    other_deductions: sum("other_deductions"),
    employer_ni: sum("employer_ni"),
    employer_pension: sum("employer_pension"),
    net_pay: sum("net_pay"),
    employee_pension: sum("employee_pension"),
    loans: sum("loans"),
  };
  const deductions = round2(t.employee_ni + t.income_tax + t.other_deductions + t.employee_pension + t.loans);
  const employer_cost = round2(t.employer_ni + t.employer_pension);
  return { ...t, deductions, employer_cost, total_cost: round2(t.gross_pay + employer_cost) };
}

async function lockRun(client: PoolClient, companyId: string, id: string): Promise<RunRow> {
  const { rows } = await client.query(`SELECT id FROM hr_pay_runs WHERE company_id = $1 AND id = $2 FOR UPDATE`, [companyId, id]);
  if (!rows.length) throw new PayrollError("This payroll period was not found.", 404);
  const r = await client.query(`${RUN_SELECT} WHERE r.company_id = $1 AND r.id = $2`, [companyId, id]);
  return toPeriod(r.rows[0]) as RunRow;
}

const draftOnly = (run: PayrollPeriod) => {
  if (run.status !== "draft") throw new PayrollError(`${run.run_no} is posted: reverse the posting to change it.`, 409);
};

const periodLabel = (start: string, end: string) => {
  const f = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${f(start)} – ${f(end)}`;
};

async function detail(db: Db, companyId: string, id: string): Promise<PayrollPeriodDetail> {
  const r = await db.query(`${RUN_SELECT} WHERE r.company_id = $1 AND r.id = $2`, [companyId, id]);
  if (!r.rows.length) throw new PayrollError("This payroll period was not found.", 404);
  const period = toPeriod(r.rows[0]);
  const e = await db.query(`${ENTRY_SELECT} WHERE p.company_id = $1 AND p.pay_run_id = $2 ORDER BY p.employee_code NULLS LAST, p.employee_name`, [
    companyId,
    id,
  ]);
  const entries = e.rows.map(toEntry);
  const totals = totalsOf(entries);
  const settings = await PayrollSettingsService.get(db, companyId);
  const accounts = await PayrollSettingsService.accounts(db, companyId, settings);
  const journalTotals: JournalTotals = { ...totals };
  const publicTotals: PayrollTotals = {
    employees: totals.employees,
    gross_pay: totals.gross_pay,
    employee_ni: totals.employee_ni,
    income_tax: totals.income_tax,
    other_deductions: totals.other_deductions,
    employer_ni: totals.employer_ni,
    employer_pension: totals.employer_pension,
    deductions: totals.deductions,
    net_pay: totals.net_pay,
    employer_cost: totals.employer_cost,
    total_cost: totals.total_cost,
  };
  return {
    ...period,
    entries,
    totals: publicTotals,
    journal: journalPreview(journalTotals, settings, accounts),
  };
}

/* ---------------------------------------------------------------- employees */

const EMPLOYEE_SNAPSHOT = `
  SELECT e.id::text AS id, e.employee_code, ${EMPLOYEE_NAME} AS name, d.name AS department_name,
         COALESCE(NULLIF(e.job_title, ''), des.name) AS job_title, e.national_insurance_no, e.email,
         e.bank_account_name, e.bank_sort_code, e.bank_account_no, COALESCE(pe.tax_code, '') AS tax_code
    FROM employees e
    LEFT JOIN hr_departments d ON d.id = e.department_id
    LEFT JOIN hr_designations des ON des.id = e.designation_id
    LEFT JOIN hr_payroll_employees pe ON pe.company_id = e.company_id AND pe.employee_id = e.id`;

type Snapshot = {
  id: string;
  employee_code: string | null;
  name: string;
  department_name: string | null;
  job_title: string | null;
  national_insurance_no: string | null;
  email: string | null;
  bank_account_name: string | null;
  bank_sort_code: string | null;
  bank_account_no: string | null;
  tax_code: string;
};

const SNAPSHOT_COLUMNS = `employee_code, employee_name, department_name, job_title, ni_number, employee_email,
  bank_account_name, bank_sort_code, bank_account_no, tax_code`;
const snapshotValues = (s: Snapshot) => [
  s.employee_code,
  s.name,
  s.department_name,
  s.job_title,
  s.national_insurance_no,
  s.email,
  s.bank_account_name,
  s.bank_sort_code,
  s.bank_account_no,
  s.tax_code ?? "",
];

/** Adds employees to a period (figures zero unless given). Returns how many were added. */
async function addEntries(
  client: PoolClient,
  companyId: string,
  runId: string,
  employees: Snapshot[],
  figuresFor: (employeeId: string) => Partial<Record<PayrollFigure, number>> = () => ({}),
): Promise<number> {
  let added = 0;
  for (const s of employees) {
    const f = figuresFor(s.id);
    const v = PAYROLL_FIGURES.map((k) => round2(f[k] ?? 0));
    const net = round2(v[0] - v[1] - v[2] - v[3]);
    const res = await client.query(
      `INSERT INTO hr_payslips (company_id, pay_run_id, employee_id, ${SNAPSHOT_COLUMNS},
                                gross_pay, employee_ni, income_tax, other_deductions, employer_ni, employer_pension, net_pay)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       ON CONFLICT (pay_run_id, employee_id) DO NOTHING`,
      [companyId, runId, s.id, ...snapshotValues(s), ...v, net],
    );
    added += res.rowCount ?? 0;
  }
  return added;
}

async function refreshTotals(client: PoolClient, companyId: string, runId: string): Promise<void> {
  await client.query(
    `UPDATE hr_pay_runs r SET
        employee_count = t.n, total_gross = t.gross, total_tax = t.tax, total_employee_ni = t.ee_ni,
        total_employer_ni = t.er_ni, total_employer_pension = t.er_pension, total_other_deductions = t.other,
        total_net = t.net, total_employer_cost = t.gross + t.er_ni + t.er_pension, calculated_at = now(), updated_at = now()
       FROM (SELECT COUNT(*)::int AS n, COALESCE(SUM(gross_pay), 0) AS gross, COALESCE(SUM(income_tax), 0) AS tax,
                    COALESCE(SUM(employee_ni), 0) AS ee_ni, COALESCE(SUM(employer_ni), 0) AS er_ni,
                    COALESCE(SUM(employer_pension), 0) AS er_pension, COALESCE(SUM(other_deductions), 0) AS other,
                    COALESCE(SUM(net_pay), 0) AS net
               FROM hr_payslips WHERE company_id = $1 AND pay_run_id = $2) t
      WHERE r.company_id = $1 AND r.id = $2`,
    [companyId, runId],
  );
}

/** Net pay of every entry of a run, from its figures. */
async function recalcNet(client: PoolClient, companyId: string, runId: string): Promise<void> {
  await client.query(
    `UPDATE hr_payslips SET
        net_pay = gross_pay - employee_ni - income_tax - other_deductions - employee_pension - student_loan - postgrad_loan_deduction,
        updated_at = now()
      WHERE company_id = $1 AND pay_run_id = $2`,
    [companyId, runId],
  );
}

function checkDates(start: string, end: string, pay: string) {
  if (end < start) throw new PayrollError("The period end is before its start.", 422);
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000;
  if (days > 31) throw new PayrollError("A payroll period can't be longer than a month.", 422);
  if (!pay) throw new PayrollError("Choose the pay date.", 422);
}

/* ---------------------------------------------------------------- service */

export const PayrollPeriodService = {
  /** The period of a frequency starting on (or, monthly, in the month of) a date — or what a new one would be. */
  async lookup(ctx: AuthContext, frequency: PayFrequency, date: string): Promise<PayrollPeriodLookup> {
    assertCompanyWide(ctx);
    const settings = await PayrollSettingsService.get(pool, ctx.companyId);
    const defaults =
      frequency === "monthly"
        ? { pay_frequency: frequency, ...monthlyPeriod(date, settings.pay_day) }
        : { pay_frequency: frequency, period_start: date, period_end: addDays(date, 6), pay_date: addDays(date, 6) };

    const found = await pool.query<{ id: string }>(
      frequency === "monthly"
        ? `SELECT id::text AS id FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2
             AND date_trunc('month', period_start) = date_trunc('month', $3::date) ORDER BY period_start LIMIT 1`
        : `SELECT id::text AS id FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2 AND period_start = $3::date`,
      [ctx.companyId, frequency, defaults.period_start],
    );
    const summarySql = `
      SELECT r.id::text AS id, r.run_no, r.pay_frequency, to_char(r.period_start, 'YYYY-MM-DD') AS period_start,
             to_char(r.period_end, 'YYYY-MM-DD') AS period_end, to_char(r.pay_date, 'YYYY-MM-DD') AS pay_date, r.status,
             r.employee_count AS employees, r.total_net::float8 AS net_pay
        FROM hr_pay_runs r WHERE r.company_id = $1`;
    const recent = await pool.query(`${summarySql} ORDER BY r.period_start DESC, r.created_at DESC LIMIT 12`, [ctx.companyId]);
    const previous = await pool.query(`${summarySql} AND r.pay_frequency = $2 AND r.period_start < $3::date ORDER BY r.period_start DESC LIMIT 1`, [
      ctx.companyId,
      frequency,
      defaults.period_start,
    ]);
    const toSummary = (r: Record<string, unknown>) => ({ ...r, employees: Number(r.employees) || 0, net_pay: num(r.net_pay) }) as PayrollPeriodSummary;

    return {
      period: found.rows[0] ? await detail(pool, ctx.companyId, found.rows[0].id) : null,
      defaults,
      recent: recent.rows.map(toSummary),
      previous: previous.rows[0] ? toSummary(previous.rows[0]) : null,
      currency: await companyCurrency(pool, ctx.companyId),
    };
  },

  async get(ctx: AuthContext, id: string): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    return detail(pool, ctx.companyId, id);
  },

  async create(ctx: AuthContext, raw: unknown): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    const d = periodCreateSchema.parse(raw);
    checkDates(d.period_start, d.period_end, d.pay_date);
    const { tax_year, tax_period } = taxYearOf(d.pay_date, d.pay_frequency);

    const id = await withTransaction(async (client) => {
      const clash = await client.query(
        `SELECT run_no FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2 AND period_start <= $4::date AND period_end >= $3::date LIMIT 1`,
        [ctx.companyId, d.pay_frequency, d.period_start, d.period_end],
      );
      if (clash.rows.length) throw new PayrollError(`${clash.rows[0].run_no} already covers these dates.`, 409);

      const currency = await companyCurrency(client, ctx.companyId);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO hr_pay_runs (company_id, run_no, pay_frequency, period_start, period_end, pay_date, tax_year, tax_period,
                                  status, currency, notes, created_by)
         VALUES ($1, get_next_sequence($1, 'payroll'), $2, $3, $4, $5, $6, $7, 'draft', $8, NULLIF($9, ''), $10)
         RETURNING id::text AS id`,
        [ctx.companyId, d.pay_frequency, d.period_start, d.period_end, d.pay_date, tax_year, tax_period, currency, d.notes ?? "", ctx.userId],
      );
      const runId = rows[0]?.id;
      if (!runId) throw new PayrollError("Could not number the payroll period. Check Setup › Module Codes (Payroll).", 500);

      if (d.add_employees) {
        const emp = await client.query<Snapshot>(
          `${EMPLOYEE_SNAPSHOT}
            WHERE e.company_id = $1 AND e.status = 'active'
              AND (e.hire_date IS NULL OR e.hire_date <= $3::date)
              AND (e.termination_date IS NULL OR e.termination_date >= $2::date)
            ORDER BY e.employee_code NULLS LAST, 3`,
          [ctx.companyId, d.period_start, d.period_end],
        );
        let previous = new Map<string, Record<PayrollFigure, number>>();
        if (d.copy_previous) {
          const prev = await client.query(
            `SELECT p.employee_id::text AS employee_id, ${PAYROLL_FIGURES.map((f) => `p.${f}`).join(", ")}
               FROM hr_payslips p
              WHERE p.company_id = $1 AND p.pay_run_id = (
                SELECT id FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2 AND period_start < $3::date
                 ORDER BY period_start DESC LIMIT 1)`,
            [ctx.companyId, d.pay_frequency, d.period_start],
          );
          previous = new Map(
            prev.rows.map((r) => [r.employee_id, Object.fromEntries(PAYROLL_FIGURES.map((f) => [f, num(r[f])])) as Record<PayrollFigure, number>]),
          );
        }
        await addEntries(client, ctx.companyId, runId, emp.rows, (eid) => previous.get(eid) ?? {});
      }
      await refreshTotals(client, ctx.companyId, runId);
      return runId;
    });
    return detail(pool, ctx.companyId, id);
  },

  /** Saves the dates, notes and the figures typed on the page (draft only). */
  async save(ctx: AuthContext, id: string, raw: unknown): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    const d = periodSaveSchema.parse(raw);
    checkDates(d.period_start, d.period_end, d.pay_date);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      const clash = await client.query(
        `SELECT run_no FROM hr_pay_runs WHERE company_id = $1 AND pay_frequency = $2 AND id <> $3
            AND period_start <= $5::date AND period_end >= $4::date LIMIT 1`,
        [ctx.companyId, run.pay_frequency, id, d.period_start, d.period_end],
      );
      if (clash.rows.length) throw new PayrollError(`${clash.rows[0].run_no} already covers these dates.`, 409);
      const { tax_year, tax_period } = taxYearOf(d.pay_date, run.pay_frequency);
      await client.query(
        `UPDATE hr_pay_runs SET period_start = $3, period_end = $4, pay_date = $5, tax_year = $6, tax_period = $7,
                notes = NULLIF($8, ''), updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [ctx.companyId, id, d.period_start, d.period_end, d.pay_date, tax_year, tax_period, d.notes ?? ""],
      );
      for (const e of d.entries) {
        const sets: string[] = [];
        const params: unknown[] = [ctx.companyId, id, e.id];
        for (const f of PAYROLL_FIGURES) {
          if (e[f] === undefined) continue;
          params.push(e[f]);
          sets.push(`${f} = $${params.length}`);
        }
        if (!sets.length) continue;
        const res = await client.query(`UPDATE hr_payslips SET ${sets.join(", ")} WHERE company_id = $1 AND pay_run_id = $2 AND id = $3`, params);
        if (!res.rowCount) throw new PayrollError("An employee on the page is no longer in this period. Reload and try again.", 409);
      }
      await recalcNet(client, ctx.companyId, id);
      await refreshTotals(client, ctx.companyId, id);
    });
    return detail(pool, ctx.companyId, id);
  },

  async remove(ctx: AuthContext, id: string): Promise<void> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      if (run.journal_id) throw new PayrollError("This period has a journal: reverse it first.", 409);
      await client.query(`DELETE FROM hr_pay_runs WHERE company_id = $1 AND id = $2`, [ctx.companyId, id]);
    });
  },

  /** Active employees not yet in the period, for Add Employee. */
  async employeeOptions(ctx: AuthContext, periodId: string | null, search: string): Promise<PayrollEmployeeOption[]> {
    assertCompanyWide(ctx);
    const params: unknown[] = [ctx.companyId];
    let where = `e.company_id = $1`;
    if (periodId) {
      params.push(periodId);
      where += ` AND NOT EXISTS (SELECT 1 FROM hr_payslips p WHERE p.company_id = e.company_id AND p.pay_run_id = $${params.length}::uuid AND p.employee_id = e.id)`;
    }
    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      where += ` AND (e.employee_code ILIKE $${params.length} OR ${EMPLOYEE_NAME} ILIKE $${params.length})`;
    }
    const { rows } = await pool.query(
      `SELECT e.id::text AS id, e.employee_code, ${EMPLOYEE_NAME} AS name, d.name AS department_name, e.email
         FROM employees e LEFT JOIN hr_departments d ON d.id = e.department_id
        WHERE ${where}
        ORDER BY (e.status = 'active') DESC, e.employee_code NULLS LAST, 3
        LIMIT 100`,
      params,
    );
    return rows as PayrollEmployeeOption[];
  },

  async addEmployees(ctx: AuthContext, id: string, raw: unknown): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    const { ids } = idListSchema.parse(raw);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      const emp = await client.query<Snapshot>(`${EMPLOYEE_SNAPSHOT} WHERE e.company_id = $1 AND e.id = ANY($2::uuid[])`, [ctx.companyId, ids]);
      if (emp.rows.length !== new Set(ids).size) throw new PayrollError("An employee was not found.", 404);
      await addEntries(client, ctx.companyId, id, emp.rows);
      await refreshTotals(client, ctx.companyId, id);
    });
    return detail(pool, ctx.companyId, id);
  },

  async removeEntries(ctx: AuthContext, id: string, raw: unknown): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    const { ids } = idListSchema.parse(raw);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      await client.query(`DELETE FROM hr_payslips WHERE company_id = $1 AND pay_run_id = $2 AND id = ANY($3::uuid[])`, [ctx.companyId, id, ids]);
      await refreshTotals(client, ctx.companyId, id);
    });
    return detail(pool, ctx.companyId, id);
  },

  /** Figures from a provider file, matched by employee number; employees not yet in the period are added. */
  async importRows(ctx: AuthContext, id: string, raw: unknown): Promise<PayrollImportResult & { period: PayrollPeriodDetail }> {
    assertCompanyWide(ctx);
    const { rows } = importSchema.parse(raw);
    const result = await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      const codes = [...new Set(rows.map((r) => r.employee_code.toLowerCase()))];
      const emp = await client.query<Snapshot>(`${EMPLOYEE_SNAPSHOT} WHERE e.company_id = $1 AND lower(e.employee_code) = ANY($2::text[])`, [
        ctx.companyId,
        codes,
      ]);
      const byCode = new Map(emp.rows.map((e) => [String(e.employee_code).toLowerCase(), e]));
      const unmatched = codes.filter((c) => !byCode.has(c)).map((c) => rows.find((r) => r.employee_code.toLowerCase() === c)?.employee_code ?? c);

      const existing = await client.query<{ employee_id: string }>(
        `SELECT employee_id::text AS employee_id FROM hr_payslips WHERE company_id = $1 AND pay_run_id = $2`,
        [ctx.companyId, id],
      );
      const inPeriod = new Set(existing.rows.map((r) => r.employee_id));
      const missing = [...byCode.values()].filter((e) => !inPeriod.has(e.id));
      const added = await addEntries(client, ctx.companyId, id, missing);

      let updated = 0;
      for (const row of rows) {
        const e = byCode.get(row.employee_code.toLowerCase());
        if (!e) continue;
        const sets: string[] = [];
        const params: unknown[] = [ctx.companyId, id, e.id];
        for (const f of PAYROLL_FIGURES) {
          if (row[f] === undefined) continue;
          params.push(row[f]);
          sets.push(`${f} = $${params.length}`);
        }
        if (!sets.length) continue;
        const res = await client.query(`UPDATE hr_payslips SET ${sets.join(", ")} WHERE company_id = $1 AND pay_run_id = $2 AND employee_id = $3`, params);
        updated += res.rowCount ?? 0;
      }
      await recalcNet(client, ctx.companyId, id);
      await refreshTotals(client, ctx.companyId, id);
      return { updated, added, unmatched };
    });
    return { ...result, period: await detail(pool, ctx.companyId, id) };
  },

  /** Posts the consolidated journal on the pay date; the figures can't be changed after. */
  async post(ctx: AuthContext, id: string): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      draftOnly(run);
      await recalcNet(client, ctx.companyId, id);
      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE net_pay < 0)::int AS negative,
                COUNT(*) FILTER (WHERE gross_pay = 0)::int AS empty,
                bool_or(employee_id = (SELECT employee_id FROM users WHERE id = $3)) AS own
           FROM hr_payslips WHERE company_id = $2 AND pay_run_id = $1`,
        [id, ctx.companyId, ctx.userId],
      );
      const check = rows[0];
      if (!check.n) throw new PayrollError("Add employees to the period first.", 422);
      if (check.negative) throw new PayrollError(`${check.negative} employee(s) have a net pay below zero: check their figures.`, 422);
      if (check.empty === check.n) throw new PayrollError("Enter the payroll figures first: every gross salary is zero.", 422);
      if (check.own && !ctx.isAdmin) throw new PayrollError("Your own pay is in this period: ask someone else to post it.", 403);

      // Employee details as they are when posted (name, department, bank, email)
      const ids = await client.query<{ employee_id: string }>(
        `SELECT employee_id::text AS employee_id FROM hr_payslips WHERE company_id = $1 AND pay_run_id = $2`,
        [ctx.companyId, id],
      );
      const emp = await client.query<Snapshot>(`${EMPLOYEE_SNAPSHOT} WHERE e.company_id = $1 AND e.id = ANY($2::uuid[])`, [
        ctx.companyId,
        ids.rows.map((r) => r.employee_id),
      ]);
      for (const s of emp.rows) {
        await client.query(
          `UPDATE hr_payslips SET (${SNAPSHOT_COLUMNS}) = ROW($4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            WHERE company_id = $1 AND pay_run_id = $2 AND employee_id = $3`,
          [ctx.companyId, id, s.id, ...snapshotValues(s)],
        );
      }
      await refreshTotals(client, ctx.companyId, id);

      const full = await detail(client, ctx.companyId, id);
      const settings = await PayrollSettingsService.get(client, ctx.companyId);
      const journal = await postPayrollJournal(
        client,
        ctx.companyId,
        ctx.userId,
        { id, run_no: run.run_no, pay_date: run.pay_date, label: periodLabel(run.period_start, run.period_end) },
        full.journal,
        settings,
      );
      await client.query(
        `UPDATE hr_pay_runs SET status = 'approved', journal_id = $3, reversal_journal_id = NULL, approved_at = now(), approved_by = $4, updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [ctx.companyId, id, journal.id, ctx.userId],
      );
    });
    return detail(pool, ctx.companyId, id);
  },

  /** Reverses the journal and opens the period again; its payslips leave the Employee Portal. */
  async reverse(ctx: AuthContext, id: string): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      if (run.status === "draft") throw new PayrollError(`${run.run_no} isn't posted.`, 409);
      let reversal: string | null = null;
      if (run.journal_id) {
        reversal = (await reversePayrollJournal(client, ctx.companyId, ctx.userId, { id, run_no: run.run_no, pay_date: run.pay_date, journal_id: run.journal_id }))
          .id;
      }
      await client.query(
        `UPDATE hr_pay_runs SET status = 'draft', journal_id = NULL, reversal_journal_id = $3, approved_at = NULL, approved_by = NULL,
                paid_at = NULL, paid_by = NULL, payslips_generated_at = NULL, payslips_generated_by = NULL, updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [ctx.companyId, id, reversal],
      );
    });
    return detail(pool, ctx.companyId, id);
  },

  /** Releases the period's payslips to the Employee Portal (posted periods only). */
  async generatePayslips(ctx: AuthContext, id: string): Promise<PayrollPeriodDetail> {
    assertCompanyWide(ctx);
    await withTransaction(async (client) => {
      const run = await lockRun(client, ctx.companyId, id);
      if (run.status === "draft") throw new PayrollError("Post the payroll to the General Journal first: payslips are made from posted figures.", 409);
      await client.query(
        `UPDATE hr_pay_runs SET payslips_generated_at = now(), payslips_generated_by = $3, updated_at = now() WHERE company_id = $1 AND id = $2`,
        [ctx.companyId, id, ctx.userId],
      );
    });
    return detail(pool, ctx.companyId, id);
  },
};
