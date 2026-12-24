-- scripts/sql/2026-12-24_inventory_systems_costing.sql
--
-- Inventory system (perpetual / periodic), company costing method, debit note stock that
-- has been transferred and come back. Run once before deploying the matching code.
--
-- 1. Company costing method: one method for all items.
--      companies.pending_costing_method / pending_costing_effective_date: a change made after
--      stock has moved, waiting for the next financial year.
--      Every item follows the company method (backfilled, then kept so by a trigger).
-- 2. Stock layer origin: inventory_ledger_entries.origin_layer_id is the purchase receipt
--    layer a stock layer was copied from (transfer in, reversal). Backfilled for transfers
--    already posted, so stock transferred back to its receiving warehouse can be returned on
--    a debit note again.
-- 3. inventory_closing_valuations: periodic closing stock valuation runs.
-- 4. New movement / journal types if transaction_type is an enum.

BEGIN;

-- 1. Company costing method ------------------------------------------------------------------
DO $$
DECLARE
  method_type text;
BEGIN
  SELECT udt_name INTO method_type
    FROM information_schema.columns
   WHERE table_name = 'companies' AND column_name = 'costing_method'
   LIMIT 1;

  IF method_type IS NULL THEN
    RAISE EXCEPTION 'companies.costing_method is missing';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'companies' AND column_name = 'pending_costing_method') THEN
    EXECUTE format('ALTER TABLE companies ADD COLUMN pending_costing_method %I', method_type);
  END IF;
END $$;

ALTER TABLE companies ADD COLUMN IF NOT EXISTS pending_costing_effective_date date;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS costing_method_changed_at timestamptz;

UPDATE companies SET costing_method = 'FIFO' WHERE costing_method IS NULL;

-- Items take the company method (the column types may differ: compare as text)
DO $$
DECLARE
  item_type text;
BEGIN
  SELECT udt_name INTO item_type
    FROM information_schema.columns
   WHERE table_name = 'items' AND column_name = 'costing_method'
   LIMIT 1;

  EXECUTE format(
    'UPDATE items i SET costing_method = c.costing_method::text::%I
       FROM companies c
      WHERE c.id = i.company_id
        AND i.costing_method::text IS DISTINCT FROM c.costing_method::text',
    item_type);

  EXECUTE format($f$
    CREATE OR REPLACE FUNCTION items_follow_company_costing() RETURNS trigger
    LANGUAGE plpgsql AS $body$
    DECLARE
      m text;
    BEGIN
      SELECT costing_method::text INTO m FROM companies WHERE id = NEW.company_id;
      IF m IS NOT NULL THEN
        NEW.costing_method := m::%I;
      END IF;
      RETURN NEW;
    END $body$;
  $f$, item_type);
END $$;

DROP TRIGGER IF EXISTS trg_items_follow_company_costing ON items;
CREATE TRIGGER trg_items_follow_company_costing
  BEFORE INSERT OR UPDATE OF costing_method ON items
  FOR EACH ROW EXECUTE FUNCTION items_follow_company_costing();

-- 2. Stock layer origin ----------------------------------------------------------------------
ALTER TABLE inventory_ledger_entries ADD COLUMN IF NOT EXISTS origin_layer_id uuid;

CREATE INDEX IF NOT EXISTS ix_ile_origin_layer
  ON inventory_ledger_entries (company_id, origin_layer_id)
  WHERE origin_layer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_ile_receipt_layers
  ON inventory_ledger_entries (company_id, reference_line_id)
  WHERE direction = 'IN' AND reference_type = 'PURCHASE_RECEIPT';

-- 3. Closing stock valuations ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_closing_valuations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL,
  as_of_date  date NOT NULL,
  stock_value numeric(18, 2) NOT NULL DEFAULT 0,
  gl_balance  numeric(18, 2) NOT NULL DEFAULT 0,
  adjustment  numeric(18, 2) NOT NULL DEFAULT 0,
  journal_id  uuid,
  posted_by   text,
  posted_at   timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_inventory_closing_company_date
  ON inventory_closing_valuations (company_id, as_of_date DESC);

COMMIT;

-- 2b. Backfill the origin of transferred stock ------------------------------------------------
-- A transfer writes, per layer it takes, one OUT entry (whose allocation row points at the
-- source layer) and one IN entry with the same transfer line, quantity, batch, serial, use-by
-- date and cost. Each IN entry gets the origin of its source layer; repeated so stock moved
-- more than once (A → B → A) leads back to the receipt.
DO $$
DECLARE
  pass int := 0;
  changed bigint;
BEGIN
  LOOP
    pass := pass + 1;
    WITH pairs AS (
      SELECT DISTINCT ON (tin.id)
             tin.id AS in_id,
             COALESCE(src.origin_layer_id, src.id) AS origin
        FROM inventory_ledger_entries tin
        JOIN inventory_ledger_entries tout
          ON tout.company_id = tin.company_id
         AND tout.transaction_type::text = 'STOCK_TRANSFER_OUT'
         AND tout.reference_id = tin.reference_id
         AND tout.reference_line_id = tin.reference_line_id
         AND tout.item_id = tin.item_id
         AND tout.quantity = tin.quantity
         AND COALESCE(tout.batch_no, '') = COALESCE(tin.batch_no, '')
         AND COALESCE(tout.serial_no, '') = COALESCE(tin.serial_no, '')
         AND tout.expiry_date IS NOT DISTINCT FROM tin.expiry_date
         AND tout.total_cost = tin.total_cost
        JOIN inventory_allocations ia ON ia.outbound_entry_id = tout.id
        JOIN inventory_ledger_entries src ON src.id = ia.inbound_entry_id
       WHERE tin.transaction_type::text = 'STOCK_TRANSFER_IN'
         AND tin.direction = 'IN'
       ORDER BY tin.id, tout.created_at
    )
    UPDATE inventory_ledger_entries ile
       SET origin_layer_id = pairs.origin
      FROM pairs
     WHERE ile.id = pairs.in_id
       AND ile.origin_layer_id IS DISTINCT FROM pairs.origin
       AND pairs.origin <> ile.id;
    GET DIAGNOSTICS changed = ROW_COUNT;
    EXIT WHEN changed = 0 OR pass >= 10;
  END LOOP;
  RAISE NOTICE 'Transferred stock linked to its origin in % pass(es).', pass;
END $$;

-- 4. Enum values (outside the transaction: ALTER TYPE ... ADD VALUE) -------------------------
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT DISTINCT udt_name
      FROM information_schema.columns
     WHERE column_name = 'transaction_type'
       AND table_name IN ('inventory_ledger_entries', 'inventory_cost_movements')
       AND data_type = 'USER-DEFINED'
  LOOP
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', t.udt_name, 'COSTING_METHOD_CHANGE');
  END LOOP;

  FOR t IN
    SELECT DISTINCT udt_name
      FROM information_schema.columns
     WHERE table_name = 'journal_entries' AND column_name = 'journal_type' AND data_type = 'USER-DEFINED'
  LOOP
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', t.udt_name, 'INVENTORY_CLOSING');
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', t.udt_name, 'INVENTORY_REVALUATION');
  END LOOP;
END $$;
