-- scripts/sql/2026-12-17_energy_site_name_kwh.sql
--
-- Energy sites:
--   1. Site Name is stored (edited in the site header).
--   2. Connection sizes are always kW. connection_unit is allowed to hold 'kW',
--      older MW / MVA sizes are converted (x 1,000) and every site is set to 'kW'.
-- Safe to run more than once.

-- 1. Site name
ALTER TABLE public.energy_sites ADD COLUMN IF NOT EXISTS site_name text;

-- 2a. Let connection_unit hold 'kW' (enum value, or drop a CHECK that limits it)
DO $$
DECLARE
  c record;
  dtype text;
  typ text;
BEGIN
  SELECT data_type, udt_name INTO dtype, typ
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'energy_sites' AND column_name = 'connection_unit';
  IF dtype = 'USER-DEFINED' THEN
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', typ, 'kW');
  END IF;
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.energy_sites'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%connection_unit%'
  LOOP
    EXECUTE format('ALTER TABLE public.energy_sites DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

-- 2b. Convert existing sizes to kW
--     (run in its own statement after 2a: a new enum value can only be used once committed)
UPDATE public.energy_sites
   SET connection_size = connection_size * 1000,
       connection_size_approved = connection_size_approved * 1000
 WHERE UPPER(COALESCE(connection_unit::text, '')) IN ('MW', 'MVA');

UPDATE public.energy_sites
   SET connection_unit = 'kW'
 WHERE COALESCE(connection_unit::text, '') <> 'kW';
