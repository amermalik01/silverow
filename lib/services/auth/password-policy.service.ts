// lib/services/auth/password-policy.service.ts
//
// Setup › Company › Password Settings: each company's own password rules.
//
//   min_length, require_*      checked whenever a password is set (new login, reset, own change)
//   expiry_time_days           0 = never; afterwards the user must change it at sign-in
//   reminder_start_days        reminders start this many days before expiry
//   grace_period_days          days after expiry the old password still signs in (to change it)
//   max_failed_attempts        0 = no lock-out; wrong passwords in a row before the account locks
//   lockout_minutes            0 = locked until an admin resets the password
//   require_mfa                off | admins | all: who must use two-factor authentication
//   mfa_grace_until            until this date they may still sign in without it (then must set it up)

import { runQuery } from "@/lib/db";

export type PasswordPolicy = {
  min_length: number;
  require_uppercase: boolean;
  require_lowercase: boolean;
  require_number: boolean;
  require_symbol: boolean;
  expiry_time_days: number;
  reminder_start_days: number;
  grace_period_days: number;
  max_failed_attempts: number;
  lockout_minutes: number;
  require_mfa: "off" | "admins" | "all";
  mfa_grace_until: string | null;
};

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  min_length: 8,
  require_uppercase: false,
  require_lowercase: false,
  require_number: false,
  require_symbol: false,
  expiry_time_days: 0,
  reminder_start_days: 14,
  grace_period_days: 3,
  max_failed_attempts: 5,
  lockout_minutes: 15,
  require_mfa: "off",
  mfa_grace_until: null,
};

const cache = new Map<string, { at: number; policy: PasswordPolicy }>();
const CACHE_MS = 60_000;

const int = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};

export class PasswordPolicyService {
  static async get(companyId: string | null | undefined): Promise<PasswordPolicy> {
    if (!companyId) return DEFAULT_PASSWORD_POLICY;
    const hit = cache.get(companyId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.policy;
    let policy = DEFAULT_PASSWORD_POLICY;
    try {
      const { rows } = await runQuery<Record<string, unknown>>(`SELECT *, to_char(mfa_grace_until, 'YYYY-MM-DD') AS mfa_grace_day FROM company_password_settings WHERE company_id = $1`, [companyId]);
      const r = rows[0];
      if (r) {
        policy = {
          min_length: int(r.min_length, DEFAULT_PASSWORD_POLICY.min_length),
          require_uppercase: Boolean(r.require_uppercase),
          require_lowercase: Boolean(r.require_lowercase),
          require_number: Boolean(r.require_number),
          require_symbol: Boolean(r.require_symbol),
          expiry_time_days: int(r.expiry_time_days, 0),
          reminder_start_days: int(r.reminder_start_days, DEFAULT_PASSWORD_POLICY.reminder_start_days),
          grace_period_days: int(r.grace_period_days, DEFAULT_PASSWORD_POLICY.grace_period_days),
          max_failed_attempts: int(r.max_failed_attempts, DEFAULT_PASSWORD_POLICY.max_failed_attempts),
          lockout_minutes: int(r.lockout_minutes, DEFAULT_PASSWORD_POLICY.lockout_minutes),
          require_mfa: r.require_mfa === "admins" || r.require_mfa === "all" ? r.require_mfa : "off",
          mfa_grace_until: r.mfa_grace_day ? String(r.mfa_grace_day) : null,
        };
      }
    } catch (err) {
      // Table / columns not created yet (run the 2026-12-30 SQL scripts): defaults apply
      const code = (err as { code?: string }).code;
      if (code !== "42P01" && code !== "42703") throw err;
    }
    cache.set(companyId, { at: Date.now(), policy });
    return policy;
  }

  static async save(companyId: string, userId: string, p: PasswordPolicy): Promise<PasswordPolicy> {
    await runQuery(
      `INSERT INTO company_password_settings (company_id, min_length, require_uppercase, require_lowercase, require_number, require_symbol,
                                              expiry_time_days, reminder_start_days, grace_period_days, max_failed_attempts, lockout_minutes,
                                              require_mfa, mfa_grace_until, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $13, $14::date, now(), $12)
       ON CONFLICT (company_id) DO UPDATE SET
         min_length = EXCLUDED.min_length, require_uppercase = EXCLUDED.require_uppercase, require_lowercase = EXCLUDED.require_lowercase,
         require_number = EXCLUDED.require_number, require_symbol = EXCLUDED.require_symbol, expiry_time_days = EXCLUDED.expiry_time_days,
         reminder_start_days = EXCLUDED.reminder_start_days, grace_period_days = EXCLUDED.grace_period_days,
         max_failed_attempts = EXCLUDED.max_failed_attempts, lockout_minutes = EXCLUDED.lockout_minutes,
         require_mfa = EXCLUDED.require_mfa, mfa_grace_until = EXCLUDED.mfa_grace_until,
         updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [
        companyId,
        p.min_length,
        p.require_uppercase,
        p.require_lowercase,
        p.require_number,
        p.require_symbol,
        p.expiry_time_days,
        p.reminder_start_days,
        p.grace_period_days,
        p.max_failed_attempts,
        p.lockout_minutes,
        userId,
        p.require_mfa,
        p.mfa_grace_until,
      ],
    );
    cache.delete(companyId);
    return this.get(companyId);
  }

  /** What is wrong with the password under the company's rules, or null when it is fine. */
  static check(policy: PasswordPolicy, password: string, who?: { email?: string | null; name?: string | null }): string | null {
    const missing: string[] = [];
    if (password.length < policy.min_length) return `The password must be at least ${policy.min_length} characters.`;
    if (password.length > 100) return "The password must be at most 100 characters.";
    if (policy.require_uppercase && !/[A-Z]/.test(password)) missing.push("a capital letter");
    if (policy.require_lowercase && !/[a-z]/.test(password)) missing.push("a small letter");
    if (policy.require_number && !/[0-9]/.test(password)) missing.push("a number");
    if (policy.require_symbol && !/[^A-Za-z0-9]/.test(password)) missing.push("a symbol");
    if (missing.length) return `The password needs ${missing.join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
    const lower = password.toLowerCase();
    const local = (who?.email ?? "").split("@")[0]?.toLowerCase();
    if (local && local.length >= 4 && lower.includes(local)) return "The password must not contain your email name.";
    return null;
  }

  /** Checks the password against the company's rules; the message, or null when it is fine. */
  static async validate(companyId: string | null | undefined, password: string, who?: { email?: string | null; name?: string | null }) {
    return this.check(await this.get(companyId), password, who);
  }

  /** When the password expires (null = never) for a password set at `changedAt`. */
  static expiresAt(policy: PasswordPolicy, changedAt: Date | null): Date | null {
    if (!policy.expiry_time_days || !changedAt) return null;
    return new Date(changedAt.getTime() + policy.expiry_time_days * 86_400_000);
  }
}
