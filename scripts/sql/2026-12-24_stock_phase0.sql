-- scripts/sql/2026-12-24_stock_phase0.sql
--
-- Stock engine, Phase 0. Run once, before deploying the Phase 0 code.
--
-- 1. Shipment / return receipt numbers (stock_dispatches.dispatch_no) are now issued per
--    company (Setup › Module Codes), so two companies can both have DSP-000001. A unique
--    index on dispatch_no alone would reject that: it is replaced by one on
--    (company_id, dispatch_no).
-- 2. New inventory movement type OUTBOUND_REVERSAL (stock put back when a debit note
--    shipment line is deleted). If transaction_type is an enum, the value is added; if a
--    CHECK constraint lists the allowed values, it is reported so it can be widened.
-- 3. Faster lookups used by the reversal and the new numbering.

BEGIN;

-- 1. dispatch_no unique per company --------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  -- Unique constraints on dispatch_no alone
  FOR r IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class t ON t.oid = con.conrelid
     WHERE t.relname = 'stock_dispatches'
       AND con.contype = 'u'
       AND array_length(con.conkey, 1) = 1
       AND con.conkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = t.oid AND attname = 'dispatch_no')
  LOOP
    EXECUTE format('ALTER TABLE stock_dispatches DROP CONSTRAINT %I', r.conname);
    RAISE NOTICE 'Dropped unique constraint % on stock_dispatches(dispatch_no)', r.conname;
  END LOOP;

  -- Unique indexes on dispatch_no alone
  FOR r IN
    SELECT i.relname AS indexname
      FROM pg_index x
      JOIN pg_class i ON i.oid = x.indexrelid
      JOIN pg_class t ON t.oid = x.indrelid
     WHERE t.relname = 'stock_dispatches'
       AND x.indisunique
       AND NOT x.indisprimary
       AND x.indnatts = 1
       AND x.indkey[0] = (SELECT attnum FROM pg_attribute WHERE attrelid = t.oid AND attname = 'dispatch_no')
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS %I', r.indexname);
    RAISE NOTICE 'Dropped unique index % on stock_dispatches(dispatch_no)', r.indexname;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_stock_dispatches_company_dispatch_no
  ON stock_dispatches (company_id, dispatch_no);

-- 3. Indexes ---------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS ix_ile_company_reference_line
  ON inventory_ledger_entries (company_id, reference_type, reference_line_id);

CREATE INDEX IF NOT EXISTS ix_sequences_company_module
  ON sequences (company_id, module);

COMMIT;

-- 2. OUTBOUND_REVERSAL movement type (outside the transaction: ALTER TYPE ... ADD VALUE) ---
DO $$
DECLARE
  col_type text;
  udt text;
  chk record;
BEGIN
  SELECT data_type, udt_name INTO col_type, udt
    FROM information_schema.columns
   WHERE table_name = 'inventory_ledger_entries' AND column_name = 'transaction_type'
   LIMIT 1;

  IF col_type = 'USER-DEFINED' THEN
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', udt, 'OUTBOUND_REVERSAL');
    RAISE NOTICE 'Added OUTBOUND_REVERSAL to enum %', udt;
  END IF;

  FOR chk IN
    SELECT con.conname, pg_get_constraintdef(con.oid) AS def
      FROM pg_constraint con
      JOIN pg_class t ON t.oid = con.conrelid
     WHERE t.relname IN ('inventory_ledger_entries', 'inventory_cost_movements')
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ILIKE '%transaction_type%'
  LOOP
    RAISE WARNING 'CHECK constraint % limits transaction_type: %  -> add ''OUTBOUND_REVERSAL'' to it.', chk.conname, chk.def;
  END LOOP;
END $$;

-- Same for inventory_cost_movements.transaction_type when it is an enum
DO $$
DECLARE
  col_type text;
  udt text;
BEGIN
  SELECT data_type, udt_name INTO col_type, udt
    FROM information_schema.columns
   WHERE table_name = 'inventory_cost_movements' AND column_name = 'transaction_type'
   LIMIT 1;
  IF col_type = 'USER-DEFINED' THEN
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', udt, 'OUTBOUND_REVERSAL');
  END IF;
END $$;
