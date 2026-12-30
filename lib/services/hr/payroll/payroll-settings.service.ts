// lib/services/hr/payroll/payroll-settings.service.ts
// Payroll Setup: pay frequency and day, employer references and the G/L accounts of the journal.

import { z } from "zod";

import { pool } from "@/lib/db";
import type { Db } from "./payroll-common";
import { PayrollError } from "./payroll-common";
import {
  PAYROLL_ACCOUNT_KEYS,
  type PayrollAccountKey,
  type PayrollAccountRef,
  type PayrollSettings,
  type PayrollSettingsPage,
} from "@/types/hr/payroll";

const optionalId = z
  .union([z.string().uuid({ message: "Choose an account from the list." }), z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null);
const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => v || null);

export const payrollSettingsSchema = z.object({
  default_pay_frequency: z.enum(["monthly", "weekly"]).default("monthly"),
  pay_day: z.coerce.number().int().min(1, "Pay day must be 1–31.").max(31, "Pay day must be 1–31.").default(28),
  paye_reference: optionalText(30),
  accounts_office_reference: optionalText(30),
  ...(Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, optionalId])) as Record<PayrollAccountKey, typeof optionalId>),
});

const COLUMNS = ["default_pay_frequency", "pay_day", "paye_reference", "accounts_office_reference", ...PAYROLL_ACCOUNT_KEYS] as const;

export const PayrollSettingsService = {
  async get(db: Db, companyId: string): Promise<PayrollSettings> {
    const { rows } = await db.query(
      `SELECT ${COLUMNS.map((c) => (PAYROLL_ACCOUNT_KEYS.includes(c as PayrollAccountKey) ? `${c}::text AS ${c}` : c)).join(", ")}
         FROM hr_payroll_settings WHERE company_id = $1`,
      [companyId],
    );
    const r = rows[0] ?? {};
    return {
      default_pay_frequency: r.default_pay_frequency === "weekly" ? "weekly" : "monthly",
      pay_day: Number(r.pay_day) || 28,
      paye_reference: r.paye_reference ?? null,
      accounts_office_reference: r.accounts_office_reference ?? null,
      ...(Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, r[k] ?? null])) as Record<PayrollAccountKey, string | null>),
    };
  },

  async accounts(db: Db, companyId: string, settings: PayrollSettings): Promise<Partial<Record<PayrollAccountKey, PayrollAccountRef>>> {
    const ids = PAYROLL_ACCOUNT_KEYS.map((k) => settings[k]).filter((v): v is string => Boolean(v));
    if (!ids.length) return {};
    const { rows } = await db.query<{ id: string; code: string; name: string }>(
      `SELECT id::text AS id, code, name FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`,
      [companyId, ids],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    const out: Partial<Record<PayrollAccountKey, PayrollAccountRef>> = {};
    for (const k of PAYROLL_ACCOUNT_KEYS) {
      const a = settings[k] ? byId.get(settings[k] as string) : undefined;
      if (a) out[k] = a;
    }
    return out;
  },

  async page(companyId: string): Promise<PayrollSettingsPage> {
    const settings = await PayrollSettingsService.get(pool, companyId);
    return { settings, accounts: await PayrollSettingsService.accounts(pool, companyId, settings) };
  },

  async save(companyId: string, userId: string, raw: unknown): Promise<PayrollSettingsPage> {
    const d = payrollSettingsSchema.parse(raw);
    const ids = PAYROLL_ACCOUNT_KEYS.map((k) => d[k]).filter((v): v is string => Boolean(v));
    if (ids.length) {
      const { rows } = await pool.query(`SELECT id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [companyId, [...new Set(ids)]]);
      if (rows.length !== new Set(ids).size) throw new PayrollError("A chosen G/L account was not found in your chart of accounts.", 422);
    }
    const values = COLUMNS.map((c) => d[c]);
    await pool.query(
      `INSERT INTO hr_payroll_settings (company_id, ${COLUMNS.join(", ")}, updated_by, updated_at)
       VALUES ($1, ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}, $${COLUMNS.length + 2}, now())
       ON CONFLICT (company_id) DO UPDATE SET ${COLUMNS.map((c) => `${c} = EXCLUDED.${c}`).join(", ")},
              updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [companyId, ...values, userId],
    );
    return PayrollSettingsService.page(companyId);
  },
};
