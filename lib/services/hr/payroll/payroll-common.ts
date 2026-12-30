// lib/services/hr/payroll/payroll-common.ts
//
// Shared by the payroll services: the error type, first-use setup (the manual-entry columns,
// the company's settings row and its own "payroll" number series), permissions and helpers.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";

export class PayrollError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export type Db = Pick<PoolClient, "query">;

export const PAYROLL_PERMISSIONS = {
  view: "hr_payroll.view",
  create: "hr_payroll.create",
  edit: "hr_payroll.edit",
  delete: "hr_payroll.delete",
  approve: "hr_payroll.approve",
  post: "hr_payroll.post",
} as const;

const PERMISSION_LABELS: Record<keyof typeof PAYROLL_PERMISSIONS, string> = {
  view: "View payroll periods, entries and payslips",
  create: "Start payroll periods and add employees to them",
  edit: "Enter and import payroll figures, and change Payroll Setup",
  delete: "Remove employees from a period and delete unposted periods",
  approve: "Post the payroll journal to the G/L and reverse it",
  post: "Generate and email payslips",
};

let permissionsReady: Promise<void> | null = null;

/** Registers the Payroll permissions once per server start (also in scripts/sql/2026-12-28_payroll.sql). */
export function ensurePayrollPermissions(): Promise<void> {
  if (!permissionsReady) {
    permissionsReady = (async () => {
      for (const [action, code] of Object.entries(PAYROLL_PERMISSIONS)) {
        const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
        if (exists.rowCount) continue;
        const label = PERMISSION_LABELS[action as keyof typeof PAYROLL_PERMISSIONS];
        try {
          await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ('hr_payroll', $1, $2, $3)`, [
            action,
            code,
            label,
          ]);
        } catch {
          await pool.query(
            `INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'hr_payroll', $1, $2, $3)
             ON CONFLICT DO NOTHING`,
            [action, code, label],
          );
        }
      }
    })().catch((err) => {
      permissionsReady = null;
      throw err;
    });
  }
  return permissionsReady;
}

/** The manual-entry columns (scripts/sql/2026-12-30_payroll_manual.sql), applied once per server start. */
const MANUAL_SCHEMA_SQL = `
ALTER TABLE hr_payroll_settings ADD COLUMN IF NOT EXISTS ni_liability_account_id uuid REFERENCES chart_of_accounts(id);
ALTER TABLE hr_pay_runs
  ADD COLUMN IF NOT EXISTS payslips_generated_at timestamptz,
  ADD COLUMN IF NOT EXISTS payslips_generated_by uuid,
  ADD COLUMN IF NOT EXISTS payslips_emailed_at timestamptz;
ALTER TABLE hr_payslips ALTER COLUMN tax_code SET DEFAULT '';
ALTER TABLE hr_payslips ALTER COLUMN ni_category DROP NOT NULL;
ALTER TABLE hr_payslips
  ADD COLUMN IF NOT EXISTS employee_email text,
  ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
`;

let schemaReady: Promise<void> | null = null;

export function ensurePayrollSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const { rows } = await pool.query(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name = 'hr_payslips' AND column_name = 'emailed_at') AS ok`,
      );
      if (!rows[0]?.ok) await pool.query(MANUAL_SCHEMA_SQL);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

const readyCompanies = new Set<string>();

/** Settings row and number series for the company, the first time it uses Payroll. */
export async function ensureCompanyPayroll(companyId: string): Promise<void> {
  await ensurePayrollSchema();
  if (readyCompanies.has(companyId)) return;
  await pool.query(`INSERT INTO hr_payroll_settings (company_id) VALUES ($1) ON CONFLICT (company_id) DO NOTHING`, [companyId]);
  // The company's own payroll numbers (PR-0001…), never shared with another company
  await pool.query(
    `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
     SELECT 'payroll', 'Payroll', 'PR-', 1, 4, true
     WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = 'payroll')`,
  );
  await pool.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     SELECT $1, m.name, m.display_name, m.default_prefix, GREATEST(COALESCE(m.default_start, 1) - 1, 0), COALESCE(m.default_padding, 4)
       FROM ref_modules m WHERE m.name = 'payroll'
     ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId],
  );
  readyCompanies.add(companyId);
}

/** Payroll covers the whole company: only people with company-wide HR access may run it. */
export function assertCompanyWide(ctx: AuthContext): void {
  if (!ctx.isAdmin && ctx.scope !== "company") {
    throw new PayrollError("Payroll covers the whole company: your Payroll access must be company-wide.", 403);
  }
}

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : num(v));

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export async function companyCurrency(db: Db, companyId: string): Promise<string> {
  const { rows } = await db.query<{ base_currency: string | null }>(`SELECT base_currency FROM companies WHERE id = $1`, [companyId]);
  return rows[0]?.base_currency || "GBP";
}

/* ---------------------------------------------------------------- dates */

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A monthly period from any date in the month, with the pay date on the usual pay day. */
export function monthlyPeriod(date: string, payDay: number): { period_start: string; period_end: string; pay_date: string } {
  const [y, m] = date.split("-").map(Number);
  const last = daysInMonth(y, m);
  return { period_start: iso(y, m, 1), period_end: iso(y, m, last), pay_date: iso(y, m, Math.min(Math.max(payDay || last, 1), last)) };
}

/** UK tax year and tax period (month 1 = 6 Apr – 5 May; week 1 = 6–12 Apr) of a pay date. */
export function taxYearOf(payDate: string, frequency: "monthly" | "weekly"): { tax_year: string; tax_period: number } {
  const [y, m, d] = payDate.split("-").map(Number);
  const startYear = m > 4 || (m === 4 && d >= 6) ? y : y - 1;
  const tax_year = `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
  if (frequency === "weekly") {
    const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(startYear, 3, 6)) / 86400000);
    return { tax_year, tax_period: Math.min(Math.max(Math.floor(days / 7) + 1, 1), 53) };
  }
  const months = (y - startYear) * 12 + (m - 4) + (d >= 6 ? 1 : 0);
  return { tax_year, tax_period: Math.min(Math.max(months, 1), 12) };
}
