-- scripts/sql/2026-12-29_bank_accounts_unify.sql
--
-- One place for bank and credit card accounts: Setup › Company › Bank Accounts.
--
--   * bank_accounts gets account_type (bank | credit_card) and account_id, a real link to the
--     G/L account (filled from the old free-text "G/L No." where it matches an account code).
--     Currency names saved by older versions ("British Pound") become their code (GBP).
--   * A Bank Feed account is now only the feed setup of a company bank account: it keeps the
--     import template, the opening balance of the first reconciliation and its statement /
--     reconciliation status. Name, bank, number, currency, type and G/L account are read from
--     the bank account (view bank_feed_account_details).
--
-- Run after 2026-12-29_bank_feed.sql. Safe to run more than once.

BEGIN;

-- ===================================================================================== --
-- 1. Company bank accounts: type and G/L account
-- ===================================================================================== --

ALTER TABLE public.bank_accounts ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'bank';
ALTER TABLE public.bank_accounts ADD COLUMN IF NOT EXISTS account_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_accounts_account_type_check') THEN
    ALTER TABLE public.bank_accounts
      ADD CONSTRAINT bank_accounts_account_type_check CHECK (account_type IN ('bank', 'credit_card'));
  END IF;
  -- The G/L link as a foreign key, when account_id is a uuid column (it may exist from before)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_accounts_account_id_fkey')
     AND (SELECT data_type FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'bank_accounts' AND column_name = 'account_id') = 'uuid' THEN
    ALTER TABLE public.bank_accounts
      ADD CONSTRAINT bank_accounts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.chart_of_accounts(id);
  END IF;
END $$;

-- G/L account from the free-text G/L No. (its code, or an id), same company only
UPDATE public.bank_accounts b
   SET account_id = c.id
  FROM public.chart_of_accounts c
 WHERE b.account_id IS NULL
   AND COALESCE(btrim(b.gl_no), '') <> ''
   AND c.company_id = b.company_id
   AND (c.code = btrim(b.gl_no) OR c.id::text = btrim(b.gl_no) OR (c.code || ' - ' || c.name) = btrim(b.gl_no));

-- Currency names from older versions → their code
UPDATE public.bank_accounts b
   SET currency = cur.code
  FROM public.currencies cur
 WHERE length(btrim(COALESCE(b.currency, ''))) > 3
   AND lower(cur.name) = lower(btrim(b.currency));

CREATE INDEX IF NOT EXISTS ix_bank_accounts_gl ON public.bank_accounts (company_id, account_id);

-- ===================================================================================== --
-- 2. Bank Feed accounts → feed setup of a company bank account
-- ===================================================================================== --

DROP VIEW IF EXISTS public.bank_feed_account_details;

DO $$
DECLARE
  f record;
  bank uuid;
BEGIN
  -- Only while the old columns are still there (first run)
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'bank_feed_accounts' AND column_name = 'gl_account_id') THEN
    FOR f IN EXECUTE 'SELECT id, company_id, bank_account_id, name, account_type, gl_account_id, bank_name, account_mask, currency
                        FROM public.bank_feed_accounts' LOOP
      bank := f.bank_account_id;
      IF bank IS NULL THEN
        -- A company bank account already on the same G/L account
        SELECT b.id INTO bank FROM public.bank_accounts b
         WHERE b.company_id = f.company_id AND b.account_id = f.gl_account_id
         ORDER BY b.created_at NULLS LAST LIMIT 1;
      END IF;
      IF bank IS NULL THEN
        -- None: the feed account becomes a company bank account
        INSERT INTO public.bank_accounts (company_id, account_name, bank_name, account_no, currency, account_id, account_type)
        VALUES (f.company_id, f.name, COALESCE(NULLIF(f.bank_name, ''), f.name), COALESCE(NULLIF(f.account_mask, ''), '-'),
                f.currency, f.gl_account_id, f.account_type)
        RETURNING id INTO bank;
      END IF;
      UPDATE public.bank_accounts
         SET account_id = COALESCE(account_id, f.gl_account_id),
             account_type = CASE WHEN f.account_type = 'credit_card' THEN 'credit_card' ELSE account_type END
       WHERE id = bank;
      UPDATE public.bank_feed_accounts SET bank_account_id = bank WHERE id = f.id;
    END LOOP;

    ALTER TABLE public.bank_feed_accounts
      DROP COLUMN IF EXISTS name,
      DROP COLUMN IF EXISTS account_type,
      DROP COLUMN IF EXISTS gl_account_id,
      DROP COLUMN IF EXISTS bank_name,
      DROP COLUMN IF EXISTS account_mask,
      DROP COLUMN IF EXISTS currency;
  END IF;
END $$;

ALTER TABLE public.bank_feed_accounts ALTER COLUMN bank_account_id SET NOT NULL;

DO $$
BEGIN
  -- One feed setup per company bank account
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_feed_accounts_bank_account_key') THEN
    ALTER TABLE public.bank_feed_accounts
      ADD CONSTRAINT bank_feed_accounts_bank_account_key UNIQUE (company_id, bank_account_id);
  END IF;
  -- A bank account with a feed setup can't be deleted
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_feed_accounts_bank_account_id_fkey')
     AND (SELECT data_type FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'bank_accounts' AND column_name = 'id') = 'uuid' THEN
    ALTER TABLE public.bank_feed_accounts
      ADD CONSTRAINT bank_feed_accounts_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES public.bank_accounts(id) ON DELETE RESTRICT;
  END IF;
END $$;

-- The feed setup with the bank account's details (what the Bank Feed pages read)
CREATE VIEW public.bank_feed_account_details AS
SELECT a.id, a.company_id, a.bank_account_id, a.feed_method, a.import_template,
       a.opening_balance, a.opening_balance_date, a.statement_balance, a.statement_date, a.last_import_at,
       a.reconciled_balance, a.reconciled_date, a.is_active, a.notes, a.created_at, a.created_by, a.updated_at,
       COALESCE(NULLIF(b.preferred_name, ''), b.account_name) AS name,
       COALESCE(NULLIF(b.account_type, ''), 'bank')           AS account_type,
       b.account_id                                           AS gl_account_id,
       b.bank_name,
       CASE WHEN COALESCE(b.account_no, '') NOT IN ('', '-') THEN '****' || right(b.account_no, 4) END AS account_mask,
       CASE WHEN length(btrim(COALESCE(b.currency, ''))) = 3 THEN upper(btrim(b.currency)) ELSE 'GBP' END AS currency
  FROM public.bank_feed_accounts a
  JOIN public.bank_accounts b ON b.id = a.bank_account_id AND b.company_id = a.company_id;

COMMIT;
