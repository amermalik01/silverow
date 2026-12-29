-- scripts/sql/2026-12-29_bank_feed.sql
--
-- Finance › Bank Feed, phase 1: manual CSV / Excel statement imports, matching bank lines to
-- G/L entries of the bank account, receipts / payments / journals proposed from a bank line
-- (posted only after approval) and statement reconciliation.
--
--   * Every table carries company_id; every look-up in the app filters by it.
--   * Import and reconciliation numbers come from each company's own series
--     ("bank_feed" BF-0001, "bank_reconciliation" REC-0001), added to every company.
--   * Role permissions bank_feed.view / create / edit / delete / post (Setup › Roles › Finance).
--
-- Safe to run more than once. Run it before deploying the Bank Feed code.

BEGIN;

-- ===================================================================================== --
-- 1. Number series and permissions
-- ===================================================================================== --

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT v.name, v.display_name, v.prefix, 1, 4, true
  FROM (VALUES ('bank_feed', 'Bank Feed', 'BF-'), ('bank_reconciliation', 'Bank Reconciliation', 'REC-')) AS v(name, display_name, prefix)
 WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules m WHERE m.name = v.name);

-- Under Finance in Setup › Roles, like the other finance areas (when the column exists)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ref_modules' AND column_name = 'parent_module') THEN
    UPDATE public.ref_modules SET parent_module = 'finance' WHERE name = 'bank_feed' AND parent_module IS NULL
       AND EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'finance');
  END IF;
END $$;

-- Each company gets its own series, never shared with another company
INSERT INTO public.sequences (company_id, module, display_name, prefix, current_value, padding)
SELECT c.id, m.name, m.display_name, m.default_prefix,
       GREATEST(COALESCE(m.default_start, 1) - 1, 0), COALESCE(m.default_padding, 4)
  FROM public.companies c
 CROSS JOIN public.ref_modules m
 WHERE m.name IN ('bank_feed', 'bank_reconciliation')
ON CONFLICT (company_id, module) DO NOTHING;

DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT * FROM (VALUES
      ('view',   'View bank feed'),
      ('create', 'Add bank feed'),
      ('edit',   'Edit bank feed'),
      ('delete', 'Delete bank feed'),
      ('post',   'Post bank feed')
    ) AS t(action, label)   -- action is cast to auth_permission_action_enum below
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'bank_feed.' || p.action) THEN
      BEGIN
        INSERT INTO public.auth_permissions (module, action, code, display_name)
        VALUES ('bank_feed', p.action::auth_permission_action_enum, 'bank_feed.' || p.action, p.label);
      EXCEPTION WHEN not_null_violation THEN
        INSERT INTO public.auth_permissions (id, module, action, code, display_name)
        VALUES (gen_random_uuid(), 'bank_feed', p.action::auth_permission_action_enum, 'bank_feed.' || p.action, p.label);
      END;
    END IF;
  END LOOP;
END $$;

-- ===================================================================================== --
-- 2. Settings (one row per company)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.bank_feed_settings (
  company_id            uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  match_date_window     smallint NOT NULL DEFAULT 7 CHECK (match_date_window BETWEEN 0 AND 90),   -- days either side
  amount_tolerance      numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_tolerance >= 0),
  stale_after_days      smallint NOT NULL DEFAULT 7 CHECK (stale_after_days BETWEEN 1 AND 365),
  suspense_account_id   uuid REFERENCES public.chart_of_accounts(id),
  notify_emails         text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            uuid
);

-- ===================================================================================== --
-- 3. Feed accounts (a bank or credit card account and its G/L account)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.bank_feed_accounts (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id              uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name                    text NOT NULL,
  account_type            text NOT NULL DEFAULT 'bank' CHECK (account_type IN ('bank', 'credit_card')),
  gl_account_id           uuid NOT NULL REFERENCES public.chart_of_accounts(id),
  bank_account_id         uuid,                          -- Setup › Company › Bank Accounts (optional link)
  bank_name               text,
  account_mask            text,                          -- e.g. ****1234
  currency                text NOT NULL DEFAULT 'GBP',
  feed_method             text NOT NULL DEFAULT 'manual' CHECK (feed_method IN ('manual', 'sftp', 'open_banking')),
  -- CSV / Excel column layout: see lib/finance/bank-feed/statement-parser.ts (ImportTemplate)
  import_template         jsonb,
  -- Where the first reconciliation starts
  opening_balance         numeric(14,2) NOT NULL DEFAULT 0,
  opening_balance_date    date,
  -- Latest statement and reconciliation
  statement_balance       numeric(14,2),
  statement_date          date,
  last_import_at          timestamptz,
  reconciled_balance      numeric(14,2),
  reconciled_date         date,
  is_active               boolean NOT NULL DEFAULT true,
  notes                   text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  created_by              uuid,
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, gl_account_id)
);

CREATE INDEX IF NOT EXISTS ix_bank_feed_accounts_company ON public.bank_feed_accounts (company_id, is_active);

-- ===================================================================================== --
-- 4. Statement imports and their lines
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.bank_statement_imports (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  account_id        uuid NOT NULL REFERENCES public.bank_feed_accounts(id) ON DELETE CASCADE,
  import_no         text NOT NULL,
  source            text NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'sftp', 'open_banking')),
  file_name         text NOT NULL,
  file_hash         text NOT NULL,                    -- sha-256 of the file: the same file is never imported twice
  file_size         integer,
  statement_from    date,
  statement_to      date,
  opening_balance   numeric(14,2),
  closing_balance   numeric(14,2),
  line_count        integer NOT NULL DEFAULT 0,       -- lines imported
  duplicate_count   integer NOT NULL DEFAULT 0,       -- lines skipped as already imported
  skipped_count     integer NOT NULL DEFAULT 0,       -- rows that could not be read
  total_in          numeric(14,2) NOT NULL DEFAULT 0,
  total_out         numeric(14,2) NOT NULL DEFAULT 0,
  warnings          text[] NOT NULL DEFAULT '{}',
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid,
  UNIQUE (company_id, import_no),
  UNIQUE (company_id, account_id, file_hash)
);

CREATE INDEX IF NOT EXISTS ix_bank_statement_imports_list ON public.bank_statement_imports (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.bank_statement_lines (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  account_id          uuid NOT NULL REFERENCES public.bank_feed_accounts(id) ON DELETE CASCADE,
  import_id           uuid NOT NULL REFERENCES public.bank_statement_imports(id) ON DELETE CASCADE,
  line_no             integer NOT NULL,
  txn_date            date NOT NULL,
  value_date          date,
  amount              numeric(14,2) NOT NULL CHECK (amount <> 0),   -- + money in, − money out
  description         text NOT NULL DEFAULT '',
  reference           text,
  counterparty        text,
  bank_txn_id         text,
  balance             numeric(14,2),
  dedupe_key          text NOT NULL,        -- the same transaction from a later file is skipped
  status              text NOT NULL DEFAULT 'unmatched'
                        CHECK (status IN ('unmatched', 'proposed', 'matched', 'ignored', 'reconciled')),
  ignore_reason       text,
  matched_at          timestamptz,
  matched_by          uuid,
  reconciliation_id   uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, account_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS ix_bank_statement_lines_list ON public.bank_statement_lines (company_id, account_id, txn_date DESC);
CREATE INDEX IF NOT EXISTS ix_bank_statement_lines_status ON public.bank_statement_lines (company_id, status);
CREATE INDEX IF NOT EXISTS ix_bank_statement_lines_import ON public.bank_statement_lines (import_id, line_no);

-- ===================================================================================== --
-- 5. Matches (bank line ↔ G/L entries of the bank account)
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.bank_feed_matches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  line_id         uuid NOT NULL REFERENCES public.bank_statement_lines(id) ON DELETE CASCADE,
  gl_entry_id     text NOT NULL,          -- gl_ledger_entries.id (as text: works whatever its key type)
  amount          numeric(14,2) NOT NULL, -- + money in, − money out
  match_type      text NOT NULL DEFAULT 'manual' CHECK (match_type IN ('manual', 'created', 'auto', 'rule')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  UNIQUE (company_id, gl_entry_id)        -- a G/L entry is matched to one bank line only
);

CREATE INDEX IF NOT EXISTS ix_bank_feed_matches_line ON public.bank_feed_matches (line_id);

-- ===================================================================================== --
-- 6. Entries proposed from a bank line (receipt / payment / journal), posted on approval
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.bank_feed_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  line_id           uuid NOT NULL REFERENCES public.bank_statement_lines(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('receipt', 'payment', 'journal')),
  party_type        text CHECK (party_type IN ('customer', 'supplier')),
  party_id          uuid,
  party_name        text,
  gl_account_id     uuid REFERENCES public.chart_of_accounts(id),   -- the other side, for journals
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  posting_date      date NOT NULL,
  description       text NOT NULL,
  reference         text,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  journal_id        text,                                           -- journal_entries.id of the posted journal
  reject_reason     text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid,
  decided_at        timestamptz,
  decided_by        uuid,
  CHECK ((kind = 'journal' AND gl_account_id IS NOT NULL) OR (kind <> 'journal' AND party_id IS NOT NULL))
);

-- One entry waiting per bank line
CREATE UNIQUE INDEX IF NOT EXISTS ux_bank_feed_entries_pending ON public.bank_feed_entries (line_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ix_bank_feed_entries_status ON public.bank_feed_entries (company_id, status, created_at DESC);

-- ===================================================================================== --
-- 7. Reconciliations
-- ===================================================================================== --

CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  account_id        uuid NOT NULL REFERENCES public.bank_feed_accounts(id) ON DELETE CASCADE,
  rec_no            text NOT NULL,
  statement_date    date NOT NULL,
  opening_balance   numeric(14,2) NOT NULL,
  closing_balance   numeric(14,2) NOT NULL,   -- the statement's balance on statement_date
  cleared_total     numeric(14,2) NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalised')),
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid,
  finalised_at      timestamptz,
  finalised_by      uuid,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, rec_no)
);

-- One draft per account at a time
CREATE UNIQUE INDEX IF NOT EXISTS ux_bank_reconciliations_draft ON public.bank_reconciliations (account_id) WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS ix_bank_reconciliations_account ON public.bank_reconciliations (company_id, account_id, statement_date DESC);

CREATE TABLE IF NOT EXISTS public.bank_reconciliation_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  reconciliation_id   uuid NOT NULL REFERENCES public.bank_reconciliations(id) ON DELETE CASCADE,
  gl_entry_id         text NOT NULL,
  amount              numeric(14,2) NOT NULL,   -- debit − credit on the bank's G/L account
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, gl_entry_id)              -- a G/L entry is cleared once
);

CREATE INDEX IF NOT EXISTS ix_bank_reconciliation_items_rec ON public.bank_reconciliation_items (reconciliation_id);

COMMIT;
