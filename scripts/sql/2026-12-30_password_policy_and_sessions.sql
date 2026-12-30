-- scripts/sql/2026-12-30_password_policy_and_sessions.sql
--
-- Sign-in security:
--   * company_password_settings: each company's Password Settings (Setup › Company): length and
--     character rules, expiry, reminders, grace period, lock-out after failed sign-ins.
--   * users: failed sign-in counter and lock, token_version (raised to sign a login out of every
--     session) and keep_session_id (the one session kept after changing one's own password).
--
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS public.company_password_settings (
  company_id           uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  min_length           smallint NOT NULL DEFAULT 8  CHECK (min_length BETWEEN 6 AND 64),
  require_uppercase    boolean  NOT NULL DEFAULT false,
  require_lowercase    boolean  NOT NULL DEFAULT false,
  require_number       boolean  NOT NULL DEFAULT false,
  require_symbol       boolean  NOT NULL DEFAULT false,
  expiry_time_days     integer  NOT NULL DEFAULT 0  CHECK (expiry_time_days BETWEEN 0 AND 3650),   -- 0 = never
  reminder_start_days  integer  NOT NULL DEFAULT 14 CHECK (reminder_start_days BETWEEN 0 AND 365),
  grace_period_days    integer  NOT NULL DEFAULT 3  CHECK (grace_period_days BETWEEN 0 AND 90),
  max_failed_attempts  integer  NOT NULL DEFAULT 5  CHECK (max_failed_attempts BETWEEN 0 AND 50),   -- 0 = no lock-out
  lockout_minutes      integer  NOT NULL DEFAULT 15 CHECK (lockout_minutes BETWEEN 0 AND 10080),   -- 0 = until an admin resets the password
  updated_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid
);

-- Every company starts with the default rules
INSERT INTO public.company_password_settings (company_id)
SELECT c.id FROM public.companies c
ON CONFLICT (company_id) DO NOTHING;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_login_at        timestamptz,
  ADD COLUMN IF NOT EXISTS password_changed_at  timestamptz,
  ADD COLUMN IF NOT EXISTS failed_login_count   integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_failed_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_until         timestamptz,
  ADD COLUMN IF NOT EXISTS token_version        integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS keep_session_id      text;

-- Password age starts now for logins that never recorded one (so an expiry rule doesn't lock
-- everyone out on the day it is switched on)
UPDATE public.users SET password_changed_at = now() WHERE password_changed_at IS NULL;

COMMIT;
