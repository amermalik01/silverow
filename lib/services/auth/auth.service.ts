// lib/services/auth/auth.service.ts
//
// Sign-in with email and password, with the company's Password Settings applied:
//   * attempts limited by IP and by email (rate limit), whatever the account,
//   * the account locks after `max_failed_attempts` wrong passwords in a row (for
//     `lockout_minutes`, or until an admin resets the password when 0),
//   * an expired password signs in only during the grace period, and must then be changed,
//   * logins of a suspended company can't sign in.
// "No such user" takes as long as a wrong password, so response times don't reveal emails.
// A login with two-factor authentication gets { mfa_user_id } after the password: the sign-in
// is finished by completeMfa() once the code is checked (lib/auth.ts, MfaService).

import { randomUUID } from "crypto";
import bcrypt from "bcryptjs";

import { pool } from "@/lib/db";
import { clientIp, rateLimit, rateLimitReset } from "@/lib/auth/rate-limit";
import { MfaService } from "@/lib/services/auth/mfa.service";
import { PasswordPolicyService, type PasswordPolicy } from "@/lib/services/auth/password-policy.service";
import { ensureUserColumns } from "@/lib/services/auth/user-columns";
import { UserService } from "@/lib/services/auth/user.service";

/** Sign-in refusals the login page explains (thrown as the error message). */
export type AuthErrorCode = "RATE_LIMITED" | "ACCOUNT_LOCKED" | "PASSWORD_EXPIRED" | "COMPANY_SUSPENDED" | "MFA_EXPIRED";

export class AuthError extends Error {
  constructor(public code: AuthErrorCode) {
    super(code);
  }
}

const IP_LIMIT = { count: 30, seconds: 15 * 60 };
const EMAIL_LIMIT = { count: 10, seconds: 15 * 60 };

const USER_SELECT = `
      SELECT
        u.*,
        c.slug AS company_slug,
        c.status AS company_status,
        cc.id AS base_currency_id,
        curr.code AS base_currency_code,
        curr.symbol AS base_currency_symbol,
        (u.locked_until IS NOT NULL AND u.locked_until > now()) AS is_locked
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
      LEFT JOIN company_currencies cc ON cc.company_id = u.company_id AND cc.is_base = true AND cc.status = 1
      LEFT JOIN currencies curr ON curr.id = cc.currency_id`;

let dummyHash: string | null = null;
const dummy = () => (dummyHash ??= bcrypt.hashSync(randomUUID(), 10));

export class AuthService {
  static async validateUser(email: string, password: string, headers?: Record<string, unknown> | Headers | null) {
    await ensureUserColumns();

    const address = email.trim().toLowerCase();
    const ip = clientIp(headers ?? null);
    const [ipOk, emailOk] = await Promise.all([
      rateLimit(`login:ip:${ip}`, IP_LIMIT.count, IP_LIMIT.seconds),
      rateLimit(`login:email:${address}`, EMAIL_LIMIT.count, EMAIL_LIMIT.seconds),
    ]);
    if (!ipOk || !emailOk) throw new AuthError("RATE_LIMITED");

    const result = await pool.query(`${USER_SELECT} WHERE lower(u.email) = $1 AND u.status = 'active'`, [address]);

    const user = result.rows[0];

    if (!user) {
      await bcrypt.compare(password, dummy());
      return null;
    }

    if (user.is_locked) throw new AuthError("ACCOUNT_LOCKED");

    const policy = await PasswordPolicyService.get(user.company_id);
    const valid = await bcrypt.compare(password, user.password_hash);

    if (!valid) {
      const locked = await pool.query<{ locked: boolean }>(
        `UPDATE users
            SET failed_login_count = COALESCE(failed_login_count, 0) + 1,
                last_failed_login_at = now(),
                locked_until = CASE
                  WHEN $2::int > 0 AND COALESCE(failed_login_count, 0) + 1 >= $2::int
                    THEN CASE WHEN $3::int > 0 THEN now() + make_interval(mins => $3::int) ELSE 'infinity'::timestamptz END
                  ELSE locked_until END
          WHERE id = $1
          RETURNING (locked_until IS NOT NULL AND locked_until > now()) AS locked`,
        [user.id, policy.max_failed_attempts, policy.lockout_minutes],
      );
      if (locked.rows[0]?.locked) throw new AuthError("ACCOUNT_LOCKED");
      return null;
    }

    const checked = this.afterPassword(user, policy);

    // With two-factor the failed-attempt counter is only cleared after the code step, so wrong
    // codes keep counting towards the lock-out however many times the password is entered.
    await pool.query(
      `UPDATE users
          SET failed_login_count = CASE WHEN $3 THEN failed_login_count ELSE 0 END,
              locked_until = CASE WHEN $3 THEN locked_until ELSE NULL END,
              must_change_password = must_change_password OR $2
        WHERE id = $1`,
      [user.id, checked.mustChange, Boolean(user.mfa_enabled)],
    );
    if (!user.mfa_enabled) await rateLimitReset(`login:email:${address}`);

    // Two-factor: the code step finishes the sign-in
    if (user.mfa_enabled) return { mfa_user_id: String(user.id) } as const;

    return this.sessionUser(user, policy, checked, false);
  }

  /** After the code step: the same checks again (the login may have changed in the meantime). */
  static async completeMfa(userId: string) {
    const result = await pool.query(`${USER_SELECT} WHERE u.id = $1 AND u.status = 'active'`, [userId]);
    const user = result.rows[0];
    if (!user) return null;
    if (user.is_locked) throw new AuthError("ACCOUNT_LOCKED");
    const policy = await PasswordPolicyService.get(user.company_id);
    const checked = this.afterPassword(user, policy);
    await pool.query(`UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1`, [user.id]);
    return this.sessionUser(user, policy, checked, true);
  }

  /** Company suspended, password expired (beyond the grace period, or must be changed now). */
  private static afterPassword(user: Record<string, unknown>, policy: PasswordPolicy) {
    if (user.company_id && user.company_status === "suspended") throw new AuthError("COMPANY_SUSPENDED");
    let mustChange = Boolean(user.must_change_password);
    const changedAt = user.password_changed_at
      ? new Date(user.password_changed_at as string)
      : user.created_at
        ? new Date(user.created_at as string)
        : null;
    const expiresAt = PasswordPolicyService.expiresAt(policy, changedAt);
    if (expiresAt && expiresAt.getTime() <= Date.now()) {
      const graceEnd = expiresAt.getTime() + policy.grace_period_days * 86_400_000;
      if (Date.now() > graceEnd) throw new AuthError("PASSWORD_EXPIRED");
      mustChange = true;
    }
    return { mustChange, expiresAt };
  }

  private static async sessionUser(
    user: Record<string, unknown>,
    policy: PasswordPolicy,
    checked: { mustChange: boolean; expiresAt: Date | null },
    mfa: boolean,
  ) {
    const id = String(user.id);
    await UserService.markSignedIn(id);

    const [roles, permissions, requirement] = await Promise.all([
      this.getUserRoles(id),
      this.getUserPermissions(id),
      MfaService.requirement(id).catch(() => ({ enforcedNow: false })),
    ]);

    return {
      id,
      email: String(user.email),
      name: (user.name as string) ?? null,
      role: String(user.role ?? ""),
      roles,
      permissions,
      company_id: (user.company_id as string) ?? null,
      company_slug: (user.company_slug as string) ?? null,
      is_platform_admin: Boolean(user.is_platform_admin),
      must_change_password: checked.mustChange,
      base_currency_id: (user.base_currency_id as string) ?? null,
      base_currency_code: (user.base_currency_code as string) ?? null,
      base_currency_symbol: (user.base_currency_symbol as string) ?? null,
      token_version: Number(user.token_version ?? 0),
      session_id: randomUUID(),
      password_expires_at: checked.expiresAt ? checked.expiresAt.toISOString() : null,
      password_reminder_days: policy.reminder_start_days,
      mfa,
      mfa_setup_required: !mfa && requirement.enforcedNow,
    };
  }

  static async getUserRoles(userId: string): Promise<string[]> {
    const result = await pool.query(
      `
      SELECT r.code
      FROM user_roles ur
      INNER JOIN auth_roles r
        ON r.id = ur.role_id
      WHERE ur.user_id = $1
      `,
      [userId],
    );

    return result.rows.map((r) => r.code);
  }

  static async getUserPermissions(userId: string): Promise<string[]> {
    const result = await pool.query(
      `
      SELECT DISTINCT p.code
      FROM user_roles ur
      INNER JOIN auth_role_permissions rp
        ON rp.role_id = ur.role_id
      INNER JOIN auth_permissions p
        ON p.id = rp.permission_id
      WHERE ur.user_id = $1
      `,
      [userId],
    );

    return result.rows.map((p) => p.code);
  }
}
