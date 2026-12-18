-- scripts/sql/2026-12-18_energy_site_bess_optimizer.sql
--
-- Energy sites:
--  * BESS Brand and BESS Model are separate fields (the old "BESS Brand / Model" text is split).
--  * BESS Function holds the name from Setup > Energy > BESS Function (enum -> text, codes -> names).
--  * Optimizer and BESS Function lists live in energy_setup_lists
--    (list_type 'optimizers' / 'bess_functions'; filled on first use per company).
--  * Up to five meters per site.
-- The app applies the same changes on first use. Safe to run more than once.

ALTER TABLE public.energy_sites
  ADD COLUMN IF NOT EXISTS bess_brand text,
  ADD COLUMN IF NOT EXISTS bess_model text,
  ADD COLUMN IF NOT EXISTS bess_brand_model text;

-- BESS Function: text with names
DO $$
DECLARE
  dtype text;
BEGIN
  SELECT data_type INTO dtype
    FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'energy_sites' AND column_name = 'bess_function';
  IF dtype IS NULL THEN
    RETURN;
  END IF;
  IF dtype <> 'text' THEN
    BEGIN
      ALTER TABLE energy_sites ALTER COLUMN bess_function DROP DEFAULT;
      ALTER TABLE energy_sites ALTER COLUMN bess_function TYPE text USING bess_function::text;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'energy_sites.bess_function stays %: %', dtype, SQLERRM;
    END;
  END IF;
  BEGIN
    ALTER TABLE energy_sites ALTER COLUMN bess_function DROP NOT NULL;
  EXCEPTION WHEN others THEN
    NULL;
  END;
  SELECT data_type INTO dtype
    FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'energy_sites' AND column_name = 'bess_function';
  IF dtype = 'text' THEN
    UPDATE energy_sites
       SET bess_function = CASE bess_function
             WHEN 'TRADING' THEN 'Energy Trading'
             WHEN 'PEAK_SHAVING' THEN 'Peak Shaving'
             WHEN 'BACKUP' THEN 'Backup Power'
             WHEN 'OTHER' THEN 'Other'
           END
     WHERE bess_function IN ('TRADING', 'PEAK_SHAVING', 'BACKUP', 'OTHER');
  END IF;
END $$;

-- Meters: positions 1-5
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'energy_site_meters'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%position%'
       AND conname <> 'energy_site_meters_position_1_5'
  LOOP
    EXECUTE format('ALTER TABLE energy_site_meters DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'energy_site_meters_position_1_5') THEN
    ALTER TABLE energy_site_meters
      ADD CONSTRAINT energy_site_meters_position_1_5 CHECK (position BETWEEN 1 AND 5);
  END IF;
END $$;

-- Split the old BESS Brand / Model text
DO $$
BEGIN
  UPDATE energy_sites
     SET bess_brand = NULLIF(TRIM(split_part(bess_brand_model, '/', 1)), ''),
         bess_model = CASE
           WHEN strpos(bess_brand_model, '/') > 0
             THEN NULLIF(TRIM(substr(bess_brand_model, strpos(bess_brand_model, '/') + 1)), '')
           ELSE bess_model
         END,
         bess_brand_model = NULL
   WHERE NULLIF(TRIM(bess_brand_model), '') IS NOT NULL;
EXCEPTION WHEN others THEN
  RAISE NOTICE 'BESS Brand / Model not split: %', SQLERRM;
END $$;

-- Service Start Date = Commissioning Date + 6 months
UPDATE public.energy_sites
   SET service_start_date = (commissioning_date + interval '6 months')::date
 WHERE commissioning_date IS NOT NULL
   AND service_start_date IS DISTINCT FROM (commissioning_date + interval '6 months')::date;
