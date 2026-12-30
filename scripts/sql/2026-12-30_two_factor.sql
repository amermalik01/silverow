-- scripts/sql/2026-12-30_two_factor.sql
--
-- Two-factor authentication (authenticator-app codes, TOTP) with one-time recovery codes.
--   * users: whether 2FA is on, the encrypted key (AES-256-GCM, MFA_ENCRYPTION_KEY), a key being
--     set up, and the last accepted 30-second step (a code can't be used twice).
--   * user_mfa_recovery_codes: 10 one-time codes per login, stored as keyed hashes.
--   * auth_mfa_tickets: the short-lived ticket between the password step and the code step.
--   * company_password_settings: who must use 2FA (off / company admins / everyone) and by when.
--
-- Run after 2026-12-30_password_policy_and_sessions.sql. Safe to run more than once.

BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS mfa_enabled          boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_secret_enc       text,
  ADD COLUMN IF NOT EXISTS mfa_pending_enc      text,
  ADD COLUMN IF NOT EXISTS mfa_pending_at       timestamptz,
  ADD COLUMN IF NOT EXISTS mfa_enrolled_at      timestamptz,
  ADD COLUMN IF NOT EXISTS mfa_last_step        bigint;

CREATE TABLE IF NOT EXISTS public.user_mfa_recovery_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_user_mfa_recovery_codes_user ON public.user_mfa_recovery_codes (user_id) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.auth_mfa_tickets (
  ticket_hash text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  attempts    smallint NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_auth_mfa_tickets_expires ON public.auth_mfa_tickets (expires_at);

ALTER TABLE public.company_password_settings
  ADD COLUMN IF NOT EXISTS require_mfa      text NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS mfa_grace_until  date;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_password_settings_require_mfa_check') THEN
    ALTER TABLE public.company_password_settings
      ADD CONSTRAINT company_password_settings_require_mfa_check CHECK (require_mfa IN ('off', 'admins', 'all'));
  END IF;
END $$;

COMMIT;
