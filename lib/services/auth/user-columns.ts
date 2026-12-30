// lib/services/auth/user-columns.ts
// Adds the login-management columns on first use (also in
// scripts/sql/2026-12-08_user_login_management.sql, 2026-12-30_password_policy_and_sessions.sql
// and 2026-12-30_two_factor.sql).

import { pool } from "@/lib/db";

let ready: Promise<void> | null = null;

export function ensureUserColumns(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(`
        ALTER TABLE users
          ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
          ADD COLUMN IF NOT EXISTS password_changed_at timestamptz,
          ADD COLUMN IF NOT EXISTS failed_login_count integer NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS last_failed_login_at timestamptz,
          ADD COLUMN IF NOT EXISTS locked_until timestamptz,
          ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS keep_session_id text,
          ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS mfa_secret_enc text,
          ADD COLUMN IF NOT EXISTS mfa_pending_enc text,
          ADD COLUMN IF NOT EXISTS mfa_pending_at timestamptz,
          ADD COLUMN IF NOT EXISTS mfa_enrolled_at timestamptz,
          ADD COLUMN IF NOT EXISTS mfa_last_step bigint
      `);

      // One login per employee. Skipped (with a log) if old data has duplicates.
      try {
        await pool.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS users_company_employee_unique
          ON users (company_id, employee_id)
          WHERE employee_id IS NOT NULL
        `);
      } catch (err) {
        console.warn("[users] could not add the one-login-per-employee index:", err);
      }

      // One login per email (case-insensitive). Skipped (with a log) if old data has duplicates.
      try {
        await pool.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique
          ON users (lower(email))
        `);
      } catch (err) {
        console.warn("[users] could not add the unique-email index:", err);
      }
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }

  return ready;
}
