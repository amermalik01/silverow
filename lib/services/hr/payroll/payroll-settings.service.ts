// lib/services/hr/payroll/payroll-settings.service.ts
// Payroll › Settings: pay frequency, employer references, the journal's G/L accounts and the
// tax year rates (one set per company and tax year).

import { pool, runQuery } from "@/lib/db";
import type { TaxYearRates } from "@/lib/hr/payroll/paye";
import {
  PAYROLL_ACCOUNT_KEYS,
  type PayrollAccountKey,
  type PayrollAccountRef,
  type PayrollOptions,
  type PayrollSettings,
  type PayrollTaxYear,
} from "@/types/hr/payroll";

import { PayElementService } from "./pay-element.service";
import { PayrollError, companyCurrency, ensureCompanyPayroll, num, type Db } from "./payroll-common";

const SETTINGS_COLUMNS = `default_pay_frequency, pay_day, paye_reference, accounts_office_reference, employment_allowance,
  ${PAYROLL_ACCOUNT_KEYS.map((k) => `${k}::text AS ${k}`).join(", ")}`;

const RATE_COLUMNS = [
  "personal_allowance",
  "basic_rate_limit",
  "higher_rate_limit",
  "basic_rate",
  "higher_rate",
  "additional_rate",
  "ni_lower_earnings_limit",
  "ni_primary_threshold",
  "ni_secondary_threshold",
  "ni_upper_earnings_limit",
  "ni_upper_secondary_threshold",
  "ni_freeport_upper_threshold",
  "ni_employee_main_rate",
  "ni_employee_reduced_rate",
  "ni_employee_deferred_rate",
  "ni_employee_upper_rate",
  "ni_employer_rate",
  "employment_allowance",
  "student_loan_rate",
  "postgrad_loan_threshold",
  "postgrad_loan_rate",
  "pension_lower_limit",
  "pension_upper_limit",
] as const;

function toTaxYear(row: Record<string, unknown>): PayrollTaxYear {
  const out: Record<string, unknown> = {
    id: String(row.id),
    tax_year: String(row.tax_year),
    scottish_bands: row.scottish_bands ?? [],
    student_loan_thresholds: row.student_loan_thresholds ?? {},
  };
  for (const c of RATE_COLUMNS) out[c] = num(row[c]);
  return out as PayrollTaxYear;
}

export class PayrollSettingsService {
  static async settings(db: Db, companyId: string): Promise<PayrollSettings> {
    await ensureCompanyPayroll(companyId);
    const { rows } = await db.query<PayrollSettings>(`SELECT ${SETTINGS_COLUMNS} FROM hr_payroll_settings WHERE company_id = $1`, [companyId]);
    const s = rows[0];
    return { ...s, pay_day: num(s.pay_day) };
  }

  static async taxYears(db: Db, companyId: string): Promise<PayrollTaxYear[]> {
    await ensureCompanyPayroll(companyId);
    const { rows } = await db.query(`SELECT * FROM hr_payroll_tax_years WHERE company_id = $1 ORDER BY tax_year DESC`, [companyId]);
    return rows.map(toTaxYear);
  }

  /** Rates for a tax year; the latest year before it when that year isn't set up yet. */
  static async rates(db: Db, companyId: string, taxYear: string): Promise<{ rates: TaxYearRates; exact: boolean }> {
    await ensureCompanyPayroll(companyId);
    const { rows } = await db.query(
      `SELECT * FROM hr_payroll_tax_years WHERE company_id = $1 AND tax_year <= $2 ORDER BY tax_year DESC LIMIT 1`,
      [companyId, taxYear],
    );
    if (!rows.length) throw new PayrollError(`There are no tax rates for ${taxYear}. Add them in Payroll › Settings.`, 422);
    const year = toTaxYear(rows[0]);
    return { rates: year as unknown as TaxYearRates, exact: year.tax_year === taxYear };
  }

  static async options(companyId: string): Promise<PayrollOptions> {
    const db: Db = pool;
    const [settings, taxYears, elements, currency] = await Promise.all([
      this.settings(db, companyId),
      this.taxYears(db, companyId),
      PayElementService.list(companyId),
      companyCurrency(db, companyId),
    ]);
    const ids = PAYROLL_ACCOUNT_KEYS.map((k) => settings[k]).filter((v): v is string => Boolean(v));
    const accounts: Partial<Record<PayrollAccountKey, PayrollAccountRef>> = {};
    if (ids.length) {
      const { rows } = await runQuery<PayrollAccountRef>(
        `SELECT id::text AS id, code, name FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        [companyId, ids],
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const k of PAYROLL_ACCOUNT_KEYS) {
        const a = settings[k] ? byId.get(settings[k] as string) : undefined;
        if (a) accounts[k] = a;
      }
    }
    return {
      settings,
      accounts,
      taxYears,
      elements,
      currency,
      missingAccounts: PAYROLL_ACCOUNT_KEYS.filter((k) => !accounts[k]),
    };
  }

  static async updateSettings(companyId: string, userId: string, input: PayrollSettings): Promise<void> {
    await ensureCompanyPayroll(companyId);
    const accountIds = PAYROLL_ACCOUNT_KEYS.map((k) => input[k]).filter((v): v is string => Boolean(v));
    if (accountIds.length) {
      const { rows } = await runQuery(`SELECT id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [
        companyId,
        [...new Set(accountIds)],
      ]);
      if (rows.length !== new Set(accountIds).size) throw new PayrollError("One of the G/L accounts was not found.", 422);
    }
    await runQuery(
      `UPDATE hr_payroll_settings SET
         default_pay_frequency = $2, pay_day = $3, paye_reference = NULLIF($4, ''), accounts_office_reference = NULLIF($5, ''),
         employment_allowance = $6,
         ${PAYROLL_ACCOUNT_KEYS.map((k, i) => `${k} = $${i + 7}`).join(", ")},
         updated_at = now(), updated_by = $${PAYROLL_ACCOUNT_KEYS.length + 7}
       WHERE company_id = $1`,
      [
        companyId,
        input.default_pay_frequency,
        input.pay_day,
        input.paye_reference ?? "",
        input.accounts_office_reference ?? "",
        input.employment_allowance,
        ...PAYROLL_ACCOUNT_KEYS.map((k) => input[k] || null),
        userId,
      ],
    );
  }

  /** Adds or changes the rates of a tax year. */
  static async saveTaxYear(companyId: string, input: Omit<PayrollTaxYear, "id">): Promise<void> {
    await ensureCompanyPayroll(companyId);
    const cols = ["tax_year", "scottish_bands", "student_loan_thresholds", ...RATE_COLUMNS];
    const values = [
      input.tax_year,
      JSON.stringify(input.scottish_bands),
      JSON.stringify(input.student_loan_thresholds),
      ...RATE_COLUMNS.map((c) => input[c]),
    ];
    await runQuery(
      `INSERT INTO hr_payroll_tax_years (company_id, ${cols.join(", ")})
       VALUES ($1, ${cols.map((c, i) => (c === "scottish_bands" || c === "student_loan_thresholds" ? `$${i + 2}::jsonb` : `$${i + 2}`)).join(", ")})
       ON CONFLICT (company_id, tax_year) DO UPDATE SET
         ${cols
           .filter((c) => c !== "tax_year")
           .map((c) => `${c} = EXCLUDED.${c}`)
           .join(", ")},
         updated_at = now()`,
      [companyId, ...values],
    );
  }
}
