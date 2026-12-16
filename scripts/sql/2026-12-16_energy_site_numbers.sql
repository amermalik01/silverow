-- scripts/sql/2026-12-16_energy_site_numbers.sql
--
-- Energy Sites: Site No. becomes an auto-generated number (PE0001, PE0002, ...)
-- from the "Energy Site" number series (Setup > Module Codes, prefix PE).
-- The number users typed until now moves to the new optional "Client Site No." column.
--
-- Safe to run more than once.

BEGIN;

-- 1. Client's own site number (optional)
ALTER TABLE public.energy_sites ADD COLUMN IF NOT EXISTS client_site_no text;

-- 2. Number series template for companies created in future (lib/bootstrap/sequences.ts)
INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'energy_site', 'Energy Site', 'PE', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'energy_site');

-- 3. Number series for existing companies
INSERT INTO public.sequences (company_id, module, display_name, prefix, current_value, padding)
SELECT c.company_id, 'energy_site', 'Energy Site', 'PE', 0, 4
FROM (SELECT DISTINCT company_id FROM public.sequences) c
ON CONFLICT (company_id, module) DO NOTHING;

-- 4. Existing sites: keep the number that was typed in as Client Site No. ...
UPDATE public.energy_sites
   SET client_site_no = site_no
 WHERE client_site_no IS NULL
   AND site_no IS NOT NULL
   AND site_no !~ '^PE[0-9]+$';

-- ... and give each one a generated Site No. in the order the sites were created.
-- (Sites that already have a PE number are left alone.)
WITH numbered AS (
  SELECT s.id,
         s.company_id,
         COALESCE(q.prefix, 'PE') AS prefix,
         COALESCE(q.padding, 4) AS padding,
         COALESCE(q.current_value, 0)
           + ROW_NUMBER() OVER (PARTITION BY s.company_id ORDER BY s.created_at, s.id) AS n
  FROM public.energy_sites s
  LEFT JOIN public.sequences q ON q.company_id = s.company_id AND q.module = 'energy_site'
  WHERE s.site_no IS NULL OR s.site_no !~ '^PE[0-9]+$'
)
UPDATE public.energy_sites s
   SET site_no = numbered.prefix || LPAD(numbered.n::text, numbered.padding, '0'),
       updated_at = NOW()
  FROM numbered
 WHERE numbered.id = s.id;

-- 5. Move each company's series past the numbers just given out
UPDATE public.sequences q
   SET current_value = GREATEST(q.current_value, mx.highest)
  FROM (
    SELECT company_id, MAX(NULLIF(regexp_replace(site_no, '\D', '', 'g'), '')::int) AS highest
    FROM public.energy_sites
    WHERE site_no ~ '^PE[0-9]+$'
    GROUP BY company_id
  ) mx
 WHERE q.company_id = mx.company_id
   AND q.module = 'energy_site';

COMMIT;
