-- scripts/sql/2026-12-08_user_login_management.sql
-- Login management: first-sign-in password change, last sign-in, and one
-- login per employee. (The app also applies these on first use.)

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;

-- Check for employees linked to more than one login before adding the index:
--   SELECT company_id, employee_id, COUNT(*) FROM users
--   WHERE employee_id IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS users_company_employee_unique
  ON users (company_id, employee_id)
  WHERE employee_id IS NOT NULL;

-- One login per email (case-insensitive). Check first:
--   SELECT lower(email), COUNT(*) FROM users GROUP BY 1 HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique
  ON users (lower(email));
