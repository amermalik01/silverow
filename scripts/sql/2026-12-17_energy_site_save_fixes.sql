-- scripts/sql/2026-12-17_energy_site_save_fixes.sql
--
-- Energy sites: store every field the site form offers (saving used to be refused
-- with "... column is not available" / "... not stored" errors), and let the type
-- columns accept every option the form shows. Safe to run more than once.

-- Site settings
ALTER TABLE public.energy_sites
  ADD COLUMN IF NOT EXISTS service_start_date date,
  ADD COLUMN IF NOT EXISTS payment_frequency text,
  ADD COLUMN IF NOT EXISTS allow_partial_payments boolean,
  ADD COLUMN IF NOT EXISTS contract_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS payment_notes text,
  ADD COLUMN IF NOT EXISTS bess_function_trading text,
  ADD COLUMN IF NOT EXISTS bess_brand_model text;

-- BESS units, services and payments
ALTER TABLE public.energy_site_bess_units
  ADD COLUMN IF NOT EXISTS capacity_kw numeric(14,3),
  ADD COLUMN IF NOT EXISTS capacity_kwh numeric(14,3),
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE public.energy_site_services
  ADD COLUMN IF NOT EXISTS performed_by text,
  ADD COLUMN IF NOT EXISTS cost numeric(14,2),
  ADD COLUMN IF NOT EXISTS status text;

ALTER TABLE public.energy_site_payments
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS status text;

-- Service types, meter types and BESS functions offered by the form:
-- add missing enum values, or drop a CHECK that limits the column.
DO $$
DECLARE
  spec record;
  v text;
  c record;
  dtype text;
  typ text;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('energy_site_services', 'service_type', ARRAY['PREVENTIVE','MAINTENANCE','REPAIR','INSPECTION','OTHER']),
      ('energy_site_meters', 'meter_type', ARRAY['IMPORT','EXPORT','IMPORT_EXPORT','GENERATION','OTHER']),
      ('energy_sites', 'bess_function', ARRAY['TRADING','UPS','PEAK_SHAVING','BACKUP','OTHER'])
    ) AS s(tbl, col, vals)
  LOOP
    SELECT data_type, udt_name INTO dtype, typ
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = spec.tbl AND column_name = spec.col;
    IF dtype = 'USER-DEFINED' THEN
      FOREACH v IN ARRAY spec.vals LOOP
        EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', typ, v);
      END LOOP;
    END IF;
    FOR c IN
      SELECT conname FROM pg_constraint
       WHERE conrelid = ('public.' || spec.tbl)::regclass AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%' || spec.col || '%'
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', spec.tbl, c.conname);
    END LOOP;
  END LOOP;
END $$;

-- BESS units: inventory item allocated to the unit (item button on the BESS row)
ALTER TABLE public.energy_site_bess_units ADD COLUMN IF NOT EXISTS item_id uuid;
