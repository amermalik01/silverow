-- scripts/sql/2026-12-21_company_sequences_isolation.sql
--
-- Module Codes (number series) belong to one company each.
--   * every series row must have a company and point to an existing company
--   * one row per company + module (no shared or duplicate series)
--   * every company gets the default series from ref_modules it is missing
--     (existing series, prefixes and counters are never changed)
--   * Fixed Assets series are registered as defaults for all companies
--
-- Safe to run more than once.

BEGIN;

-- 1. Fixed Assets series as defaults (new companies get them through lib/bootstrap/sequences.ts)
INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT v.name, v.display_name, v.prefix, 1, 4, true
  FROM (VALUES
          ('fixed_asset',     'Fixed Asset',      'FA-'),
          ('fa_transfer',     'Asset Transfer',   'TRF-'),
          ('fa_disposal',     'Asset Disposal',   'DSP-'),
          ('fa_depreciation', 'Depreciation Run', 'FAD-')
       ) AS v(name, display_name, prefix)
 WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules m WHERE m.name = v.name);

-- 2. Series without a company can't belong to anyone: report them, then remove them
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.sequences WHERE company_id IS NULL;
  IF n > 0 THEN
    RAISE NOTICE 'Removing % number series without a company', n;
    DELETE FROM public.sequences WHERE company_id IS NULL;
  END IF;
END $$;

ALTER TABLE public.sequences ALTER COLUMN company_id SET NOT NULL;

-- 3. One series per company and module
CREATE UNIQUE INDEX IF NOT EXISTS sequences_company_module_uq ON public.sequences (company_id, module);

-- 4. Series of a deleted company go with it
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.sequences'::regclass AND contype = 'f'
       AND confrelid = 'public.companies'::regclass
  ) THEN
    ALTER TABLE public.sequences
      ADD CONSTRAINT sequences_company_fk FOREIGN KEY (company_id)
      REFERENCES public.companies (id) ON DELETE CASCADE NOT VALID;
    BEGIN
      ALTER TABLE public.sequences VALIDATE CONSTRAINT sequences_company_fk;
    EXCEPTION WHEN foreign_key_violation THEN
      RAISE NOTICE 'Some number series point to companies that no longer exist; the link is kept for new rows only.';
    END;
  END IF;
END $$;

-- 5. Every company gets the default series it is missing
INSERT INTO public.sequences (company_id, module, display_name, prefix, current_value, padding)
SELECT c.id, m.name, m.display_name, m.default_prefix,
       GREATEST(COALESCE(m.default_start, 1) - 1, 0), COALESCE(m.default_padding, 4)
  FROM public.companies c
 CROSS JOIN public.ref_modules m
 WHERE m.status = true
ON CONFLICT (company_id, module) DO NOTHING;

COMMIT;

-- Check (read only): get_next_sequence must pick the row by BOTH company and module, e.g.
--   SELECT pg_get_functiondef('public.get_next_sequence'::regproc);
-- and look for "WHERE company_id = ... AND module = ..." with FOR UPDATE / UPDATE ... RETURNING.
