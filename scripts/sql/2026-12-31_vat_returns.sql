-- scripts/sql/2026-12-31_vat_returns.sql
--
-- VAT returns: submitted online to HMRC (Making Tax Digital) or recorded as submitted by
-- other means. A submitted return closes the VAT entries it covered (their G/L lines get the
-- return's settlement number in gl_ledger_entries.vat_settlement_transaction_id) and can post
-- a VAT settlement journal to the HMRC VAT account.
--
--   vat_settings          per company: VAT registration number, settlement account, HMRC connection
--   vat_returns           one row per submitted return (boxes 1–9, HMRC receipt, journal)
--   vat_return_documents  the posted documents each return closed
--   hmrc_oauth_states     short-lived sign-in states for connecting to HMRC
--
-- Every table carries company_id; return numbers come from each company's own "vat_return"
-- number series (VR-0001). Safe to run more than once. The app applies the same on first use.

BEGIN;

CREATE TABLE IF NOT EXISTS public.vat_settings (
  company_id               uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  vrn                      text CHECK (vrn IS NULL OR vrn ~ '^[0-9]{9}$'),
  settlement_account_id    uuid REFERENCES public.chart_of_accounts(id),
  hmrc_access_enc          text,
  hmrc_refresh_enc         text,
  hmrc_token_expires_at    timestamptz,
  hmrc_refresh_expires_at  timestamptz,
  hmrc_scope               text,
  hmrc_connected_at        timestamptz,
  hmrc_connected_by        uuid,
  updated_at               timestamptz NOT NULL DEFAULT now(),
  updated_by               uuid
);

CREATE TABLE IF NOT EXISTS public.vat_returns (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id               uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  return_no                text NOT NULL,
  method                   text NOT NULL CHECK (method IN ('hmrc', 'other')),
  status                   text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'cancelled')),
  period_from              date NOT NULL,
  period_to                date NOT NULL,
  posting_date             date NOT NULL,
  include_open_before      boolean NOT NULL DEFAULT false,
  box1 numeric(16,2) NOT NULL DEFAULT 0,
  box2 numeric(16,2) NOT NULL DEFAULT 0,
  box3 numeric(16,2) NOT NULL DEFAULT 0,
  box4 numeric(16,2) NOT NULL DEFAULT 0,
  box5 numeric(16,2) NOT NULL DEFAULT 0,
  box6 numeric(16,2) NOT NULL DEFAULT 0,
  box7 numeric(16,2) NOT NULL DEFAULT 0,
  box8 numeric(16,2) NOT NULL DEFAULT 0,
  box9 numeric(16,2) NOT NULL DEFAULT 0,
  document_count           integer NOT NULL DEFAULT 0,
  settlement_tx_id         bigint NOT NULL,
  journal_id               uuid REFERENCES public.journal_entries(id),
  journal_no               text,
  reversal_journal_id      uuid REFERENCES public.journal_entries(id),
  reference                text,
  notes                    text,
  hmrc_period_key          text,
  hmrc_period_start        date,
  hmrc_period_end          date,
  hmrc_processing_date     timestamptz,
  hmrc_form_bundle_number  text,
  hmrc_payment_indicator   text,
  hmrc_charge_ref          text,
  hmrc_receipt_id          text,
  hmrc_correlation_id      text,
  hmrc_response            jsonb,
  submitted_at             timestamptz NOT NULL DEFAULT now(),
  submitted_by             uuid,
  cancelled_at             timestamptz,
  cancelled_by             uuid,
  CHECK (period_to >= period_from),
  UNIQUE (company_id, return_no)
);
CREATE INDEX IF NOT EXISTS ix_vat_returns_list ON public.vat_returns (company_id, method, submitted_at DESC);
-- An HMRC period can be submitted once
CREATE UNIQUE INDEX IF NOT EXISTS ux_vat_returns_period_key
  ON public.vat_returns (company_id, hmrc_period_key) WHERE method = 'hmrc' AND status = 'submitted';

CREATE TABLE IF NOT EXISTS public.vat_return_documents (
  return_id       uuid NOT NULL REFERENCES public.vat_returns(id) ON DELETE CASCADE,
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  journal_id      uuid NOT NULL,
  side            text NOT NULL CHECK (side IN ('sales', 'purchases')),
  posting_date    date NOT NULL,
  document_no     text,
  document_type   text,
  net_amount      numeric(16,2) NOT NULL DEFAULT 0,
  vat_amount      numeric(16,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (return_id, journal_id)
);
CREATE INDEX IF NOT EXISTS ix_vat_return_documents_company ON public.vat_return_documents (company_id, journal_id);

CREATE TABLE IF NOT EXISTS public.hmrc_oauth_states (
  state_hash  text PRIMARY KEY,
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL,
  return_to   text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Number series (each company its own, never shared)
INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'vat_return', 'VAT Return', 'VR-', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'vat_return');

INSERT INTO public.sequences (company_id, module, display_name, prefix, current_value, padding)
SELECT c.id, 'vat_return', 'VAT Return', 'VR-', 0, 4 FROM public.companies c
ON CONFLICT (company_id, module) DO NOTHING;

-- Permissions
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT * FROM (VALUES
      ('view', 'View submitted VAT returns'),
      ('post', 'Submit VAT returns (online to HMRC or by other means), cancel them and change VAT return settings')
    ) AS t(action, label)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'vat_return.' || p.action) THEN
      BEGIN
        INSERT INTO public.auth_permissions (module, action, code, display_name)
        VALUES ('vat_return', p.action::auth_permission_action_enum, 'vat_return.' || p.action, p.label);
      EXCEPTION WHEN not_null_violation THEN
        INSERT INTO public.auth_permissions (id, module, action, code, display_name)
        VALUES (gen_random_uuid(), 'vat_return', p.action::auth_permission_action_enum, 'vat_return.' || p.action, p.label);
      END;
    END IF;
  END LOOP;
END $$;

COMMIT;
