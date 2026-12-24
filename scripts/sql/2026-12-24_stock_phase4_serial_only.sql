-- scripts/sql/2026-12-24_stock_phase4_serial_only.sql
--
-- Stock engine, Phase 4: bin and serial number are one field. serial_no is the field.
--
-- 1. Every table with a bin_code column gets serial_no (if it lacks one) and the two are
--    merged: serial_no keeps its value, or takes bin_code where it was empty.
--    Rows where both were filled with DIFFERENT values are listed first (serial_no wins).
-- 2. A trigger keeps bin_code equal to serial_no on every insert and update, so no screen,
--    report or older query can ever show two different values. Code writes serial_no;
--    bin_code stays only as a read-only mirror until it is dropped in a later clean-up.
--
-- Safe to run more than once.

-- 0. Report conflicting values before merging ------------------------------------------------
DO $$
DECLARE
  t record;
  n bigint;
BEGIN
  FOR t IN
    SELECT c.table_name
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.column_name = 'bin_code'
       AND EXISTS (SELECT 1 FROM information_schema.columns s
                    WHERE s.table_schema = 'public' AND s.table_name = c.table_name AND s.column_name = 'serial_no')
       AND EXISTS (SELECT 1 FROM information_schema.tables x
                    WHERE x.table_schema = 'public' AND x.table_name = c.table_name AND x.table_type = 'BASE TABLE')
  LOOP
    EXECUTE format(
      'SELECT COUNT(*) FROM %I WHERE NULLIF(BTRIM(serial_no), '''') IS NOT NULL
         AND NULLIF(BTRIM(bin_code), '''') IS NOT NULL AND BTRIM(serial_no) <> BTRIM(bin_code)',
      t.table_name) INTO n;
    IF n > 0 THEN
      RAISE WARNING '%: % rows have different bin_code and serial_no (serial_no is kept)', t.table_name, n;
    END IF;
  END LOOP;
END $$;

-- 1 + 2. Merge and mirror --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION stock_serial_no_mirror() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.serial_no := COALESCE(NULLIF(BTRIM(NEW.serial_no), ''), NULLIF(BTRIM(NEW.bin_code), ''));
  NEW.bin_code := NEW.serial_no;
  RETURN NEW;
END $$;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables x
        ON x.table_schema = c.table_schema AND x.table_name = c.table_name AND x.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public' AND c.column_name = 'bin_code'
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS serial_no text', t.table_name);

    EXECUTE format(
      'UPDATE %I SET serial_no = COALESCE(NULLIF(BTRIM(serial_no), ''''), NULLIF(BTRIM(bin_code), '''')),
                     bin_code  = COALESCE(NULLIF(BTRIM(serial_no), ''''), NULLIF(BTRIM(bin_code), ''''))
        WHERE COALESCE(bin_code, '''') IS DISTINCT FROM COALESCE(serial_no, '''')
           OR bin_code <> BTRIM(bin_code) OR serial_no <> BTRIM(serial_no)',
      t.table_name);

    EXECUTE format('DROP TRIGGER IF EXISTS trg_stock_serial_no_mirror ON %I', t.table_name);
    EXECUTE format(
      'CREATE TRIGGER trg_stock_serial_no_mirror BEFORE INSERT OR UPDATE ON %I
         FOR EACH ROW EXECUTE FUNCTION stock_serial_no_mirror()',
      t.table_name);

    RAISE NOTICE 'serial_no is the tracking field of %', t.table_name;
  END LOOP;
END $$;

-- Serial look-ups on stock layers (allocation, availability)
CREATE INDEX IF NOT EXISTS ix_ile_serial_open
  ON inventory_ledger_entries (company_id, item_id, serial_no)
  WHERE direction = 'IN' AND remaining_quantity > 0 AND serial_no IS NOT NULL;
