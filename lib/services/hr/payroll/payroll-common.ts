// lib/services/hr/payroll/payroll-common.ts
//
// Shared by the payroll services: the error type, first-use setup for a company (settings,
// tax year rates, the company's own "payroll" number series) and the role permissions.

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
  view: "View payroll: dashboard, pay runs, payslips and payroll employees",
  create: "Create pay runs and pay elements",
  edit: "Edit draft pay runs, payslips, payroll profiles, pay elements and settings",
  delete: "Delete draft pay runs and unused pay elements",
  approve: "Approve pay runs (posts the payroll journal) and reopen approved runs",
  post: "Mark approved pay runs as paid",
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

/* Default rates for a company's first use (same as the SQL seed). */
const DEFAULT_TAX_YEARS = [
  {
    tax_year: "2025-26",
    scottish_bands: [
      { upTo: 2827, rate: 19 },
      { upTo: 14921, rate: 20 },
      { upTo: 31092, rate: 21 },
      { upTo: 62430, rate: 42 },
      { upTo: 125140, rate: 45 },
      { upTo: null, rate: 48 },
    ],
    student_loan_thresholds: { plan1: 26065, plan2: 28470, plan4: 32745, plan5: 25000 },
    lel: 6500,
  },
  {
    tax_year: "2026-27",
    scottish_bands: [
      { upTo: 3967, rate: 19 },
      { upTo: 16956, rate: 20 },
      { upTo: 31092, rate: 21 },
      { upTo: 62430, rate: 42 },
      { upTo: 125140, rate: 45 },
      { upTo: null, rate: 48 },
    ],
    student_loan_thresholds: { plan1: 26900, plan2: 29385, plan4: 33795, plan5: 25000 },
    lel: 6708,
  },
];

const readyCompanies = new Set<string>();

/** Settings row, tax years and number series for the company, the first time it uses Payroll. */
export async function ensureCompanyPayroll(companyId: string): Promise<void> {
  if (readyCompanies.has(companyId)) return;
  await pool.query(`INSERT INTO hr_payroll_settings (company_id) VALUES ($1) ON CONFLICT (company_id) DO NOTHING`, [companyId]);
  for (const y of DEFAULT_TAX_YEARS) {
    await pool.query(
      `INSERT INTO hr_payroll_tax_years (company_id, tax_year, scottish_bands, student_loan_thresholds, ni_lower_earnings_limit)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5)
       ON CONFLICT (company_id, tax_year) DO NOTHING`,
      [companyId, y.tax_year, JSON.stringify(y.scottish_bands), JSON.stringify(y.student_loan_thresholds), y.lel],
    );
  }
  // The company's own pay run numbers (PR-0001…), never shared with another company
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

/** Pay runs cover the whole company: only people with company-wide HR access may run payroll. */
export function assertCompanyWide(ctx: AuthContext): void {
  if (!ctx.isAdmin && ctx.scope !== "company") {
    throw new PayrollError("Pay runs cover the whole company: your Payroll access must be company-wide.", 403);
  }
}

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : num(v));

export async function companyCurrency(db: Db, companyId: string): Promise<string> {
  const { rows } = await db.query<{ base_currency: string | null }>(`SELECT base_currency FROM companies WHERE id = $1`, [companyId]);
  return rows[0]?.base_currency || "GBP";
}
