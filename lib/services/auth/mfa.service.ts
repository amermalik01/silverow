// lib/services/auth/mfa.service.ts
//
// Two-factor authentication with an authenticator app (TOTP) and one-time recovery codes.
//
//   setup       a new key is kept encrypted as "pending" (15 minutes) and shown as a QR code
//   confirm     the first code from the app turns 2FA on and returns 10 recovery codes (once)
//   sign-in     after the password, a 5-minute ticket (5 tries) is exchanged for a code
//   disable     needs the password and a current code; an admin can reset it for a lost phone
//
// Keys are encrypted with AES-256-GCM (lib/auth/secret-box.ts); recovery codes and tickets are
// stored as keyed hashes only. A code (its 30-second step) is accepted once.

import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";

import { pool, runQuery } from "@/lib/db";
import { keyedHash, open, seal } from "@/lib/auth/secret-box";
import { generateSecret, otpauthUri, verifyTotp } from "@/lib/auth/totp";
import { PasswordPolicyService } from "@/lib/services/auth/password-policy.service";
import { companyAdminSql } from "@/lib/services/auth/permission.service";
import { SessionStateService } from "@/lib/services/auth/session-state.service";
import { ensureUserColumns } from "@/lib/services/auth/user-columns";

export class MfaError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const ISSUER = "Silverow";
const PENDING_MINUTES = 15;
const TICKET_MINUTES = 5;
const TICKET_TRIES = 5;
const RECOVERY_COUNT = 10;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type MfaStatus = {
  enabled: boolean;
  enrolled_at: string | null;
  recovery_codes_left: number;
  required: boolean;
  required_from: string | null;
};

function recoveryCode(): string {
  const bytes = randomBytes(10);
  const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join("");
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

const normaliseRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

async function newRecoveryCodes(db: Pick<typeof pool, "query">, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_COUNT }, recoveryCode);
  await db.query(`DELETE FROM user_mfa_recovery_codes WHERE user_id = $1`, [userId]);
  for (const c of codes) {
    await db.query(`INSERT INTO user_mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)`, [userId, keyedHash(normaliseRecovery(c))]);
  }
  return codes;
}

async function loadUser(userId: string) {
  await ensureUserColumns();
  const { rows } = await runQuery<{
    id: string;
    email: string;
    company_id: string | null;
    password_hash: string;
    mfa_enabled: boolean;
    mfa_secret_enc: string | null;
    mfa_pending_enc: string | null;
    pending_fresh: boolean;
    mfa_enrolled_at: string | null;
    mfa_last_step: string | null;
    is_admin: boolean;
  }>(
    `SELECT u.id, u.email, u.company_id, u.password_hash, u.mfa_enabled, u.mfa_secret_enc, u.mfa_pending_enc,
            (u.mfa_pending_at > now() - make_interval(mins => ${PENDING_MINUTES})) AS pending_fresh,
            u.mfa_enrolled_at, u.mfa_last_step, ${companyAdminSql("u")} AS is_admin
       FROM users u WHERE u.id = $1 AND u.status = 'active'`,
    [userId],
  );
  if (!rows[0]) throw new MfaError("Login not found.", 404);
  return rows[0];
}

/** Checks a code (authenticator or, when allowed, recovery) and uses it up. */
async function spendCode(user: Awaited<ReturnType<typeof loadUser>>, code: string, allowRecovery: boolean): Promise<boolean> {
  const clean = code.trim();
  if (user.mfa_secret_enc && /^\d{6}$/.test(clean.replace(/\s+/g, ""))) {
    const step = verifyTotp(open(user.mfa_secret_enc), clean, user.mfa_last_step === null ? null : Number(user.mfa_last_step));
    if (step === null) return false;
    // Only one sign-in per step, even when two requests race
    const res = await pool.query(
      `UPDATE users SET mfa_last_step = $2 WHERE id = $1 AND (mfa_last_step IS NULL OR mfa_last_step < $2)`,
      [user.id, step],
    );
    return (res.rowCount ?? 0) > 0;
  }
  if (!allowRecovery) return false;
  const res = await pool.query(
    `UPDATE user_mfa_recovery_codes SET used_at = now()
      WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
    [user.id, keyedHash(normaliseRecovery(clean))],
  );
  return (res.rowCount ?? 0) > 0;
}

export class MfaService {
  /** Must this login use 2FA (company Password Settings), and from when. */
  static async requirement(userId: string): Promise<{ required: boolean; from: string | null; enforcedNow: boolean }> {
    const user = await loadUser(userId);
    const policy = await PasswordPolicyService.get(user.company_id);
    const required = policy.require_mfa === "all" || (policy.require_mfa === "admins" && user.is_admin);
    const from = required ? policy.mfa_grace_until : null;
    const enforcedNow = required && !user.mfa_enabled && (!from || from <= new Date().toISOString().slice(0, 10));
    return { required, from, enforcedNow };
  }

  static async status(userId: string): Promise<MfaStatus> {
    const user = await loadUser(userId);
    const left = await runQuery<{ n: number }>(`SELECT COUNT(*)::int AS n FROM user_mfa_recovery_codes WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    const req = await this.requirement(userId);
    return {
      enabled: user.mfa_enabled,
      enrolled_at: user.mfa_enrolled_at ? new Date(user.mfa_enrolled_at).toISOString() : null,
      recovery_codes_left: user.mfa_enabled ? (left.rows[0]?.n ?? 0) : 0,
      required: req.required,
      required_from: req.from,
    };
  }

  /** A new key for the authenticator app (QR code and the key to type in). */
  static async startSetup(userId: string): Promise<{ qr_svg: string; secret: string; otpauth: string }> {
    const user = await loadUser(userId);
    if (user.mfa_enabled) throw new MfaError("Two-factor authentication is already on.", 409);
    const secret = generateSecret();
    await pool.query(`UPDATE users SET mfa_pending_enc = $2, mfa_pending_at = now() WHERE id = $1`, [userId, seal(secret)]);
    const uri = otpauthUri(secret, user.email, ISSUER);
    const qr = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    return { qr_svg: qr, secret: secret.replace(/(.{4})/g, "$1 ").trim(), otpauth: uri };
  }

  /** The first code from the app turns 2FA on; the recovery codes are shown this once. */
  static async confirmSetup(userId: string, code: string): Promise<{ recovery_codes: string[] }> {
    const user = await loadUser(userId);
    if (user.mfa_enabled) throw new MfaError("Two-factor authentication is already on.", 409);
    if (!user.mfa_pending_enc || !user.pending_fresh) throw new MfaError("The set-up expired. Start again to get a new QR code.", 410);
    const secret = open(user.mfa_pending_enc);
    const step = verifyTotp(secret, code, null);
    if (step === null) throw new MfaError("That code is not right. Check the time on your phone and try the newest code.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE users SET mfa_enabled = true, mfa_secret_enc = mfa_pending_enc, mfa_pending_enc = NULL, mfa_pending_at = NULL,
                          mfa_enrolled_at = now(), mfa_last_step = $2
          WHERE id = $1`,
        [userId, step],
      );
      const codes = await newRecoveryCodes(client, userId);
      await client.query("COMMIT");
      return { recovery_codes: codes };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /** Turning it off needs the password and a current code (or a recovery code). */
  static async disable(userId: string, password: string, code: string): Promise<void> {
    const user = await loadUser(userId);
    if (!user.mfa_enabled) throw new MfaError("Two-factor authentication is not on.", 409);
    const req = await this.requirement(userId);
    if (req.required) throw new MfaError("Your company requires two-factor authentication: it can't be turned off.", 403);
    if (!(await bcrypt.compare(password, user.password_hash))) throw new MfaError("Your password is not correct.");
    if (!(await spendCode(user, code, true))) throw new MfaError("That code is not right.");
    await this.clear(userId);
  }

  /** A new set of recovery codes (the old ones stop working). Needs a current code. */
  static async regenerateCodes(userId: string, code: string): Promise<{ recovery_codes: string[] }> {
    const user = await loadUser(userId);
    if (!user.mfa_enabled) throw new MfaError("Two-factor authentication is not on.", 409);
    if (!(await spendCode(user, code, false))) throw new MfaError("That code is not right.");
    return { recovery_codes: await newRecoveryCodes(pool, userId) };
  }

  /** Admin reset (lost phone): 2FA off and the login signed out everywhere. */
  static async adminReset(companyId: string, userId: string): Promise<boolean> {
    const res = await pool.query(`SELECT 1 FROM users WHERE id::text = $1 AND company_id = $2`, [userId, companyId]);
    if (!res.rows.length) return false;
    await this.clear(userId);
    return true;
  }

  private static async clear(userId: string): Promise<void> {
    await pool.query(
      `UPDATE users SET mfa_enabled = false, mfa_secret_enc = NULL, mfa_pending_enc = NULL, mfa_pending_at = NULL,
                        mfa_enrolled_at = NULL, mfa_last_step = NULL,
                        token_version = token_version + 1, keep_session_id = NULL, updated_at = now()
        WHERE id = $1`,
      [userId],
    );
    await pool.query(`DELETE FROM user_mfa_recovery_codes WHERE user_id = $1`, [userId]);
    await SessionStateService.forget([userId]);
  }

  /* ------------------------------------------------------------------ sign-in */

  /** After a correct password: a one-time ticket for the code step. */
  static async createTicket(userId: string): Promise<string> {
    const ticket = randomBytes(32).toString("base64url");
    await pool.query(`DELETE FROM auth_mfa_tickets WHERE expires_at < now() - interval '1 day'`);
    await pool.query(
      `INSERT INTO auth_mfa_tickets (ticket_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => ${TICKET_MINUTES}))`,
      [keyedHash(ticket), userId],
    );
    return ticket;
  }

  /**
   * The code step: the user id when the ticket is valid and the code right; null otherwise.
   * "EXPIRED" when the ticket can't be used any more (time, tries, used).
   */
  static async redeemTicket(ticket: string, code: string): Promise<string | null | "EXPIRED"> {
    const hash = keyedHash(ticket);
    const { rows } = await pool.query<{ user_id: string }>(
      `UPDATE auth_mfa_tickets SET attempts = attempts + 1
        WHERE ticket_hash = $1 AND used_at IS NULL AND expires_at > now() AND attempts < ${TICKET_TRIES}
        RETURNING user_id::text AS user_id`,
      [hash],
    );
    const userId = rows[0]?.user_id;
    if (!userId) return "EXPIRED";
    let user: Awaited<ReturnType<typeof loadUser>>;
    try {
      user = await loadUser(userId);
    } catch {
      return "EXPIRED";
    }
    if (!user.mfa_enabled) return "EXPIRED";
    if (!(await spendCode(user, code, true))) {
      // Wrong codes count towards the account lock-out too (company Password Settings)
      const policy = await PasswordPolicyService.get(user.company_id);
      await pool.query(
        `UPDATE users
            SET failed_login_count = COALESCE(failed_login_count, 0) + 1,
                last_failed_login_at = now(),
                locked_until = CASE
                  WHEN $2::int > 0 AND COALESCE(failed_login_count, 0) + 1 >= $2::int
                    THEN CASE WHEN $3::int > 0 THEN now() + make_interval(mins => $3::int) ELSE 'infinity'::timestamptz END
                  ELSE locked_until END
          WHERE id = $1`,
        [userId, policy.max_failed_attempts, policy.lockout_minutes],
      );
      return null;
    }
    await pool.query(`UPDATE auth_mfa_tickets SET used_at = now() WHERE ticket_hash = $1`, [hash]);
    return userId;
  }
}
