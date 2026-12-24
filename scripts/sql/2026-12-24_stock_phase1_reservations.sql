-- scripts/sql/2026-12-24_stock_phase1_reservations.sql
--
-- Stock engine, Phase 1: one table of holds on real stock.
--
-- A reservation holds part of one stock layer (an open IN entry of inventory_ledger_entries)
-- for one document line that has not shipped yet:
--   SALES_ORDER   sales order line        (stock to ship to a customer)
--   DEBIT_NOTE    debit note line         (stock to return to a vendor)
--   ITEM_JOURNAL  negative item journal   (stock to write off)
-- Unposted stock transfers keep their holds in transfer_line_allocations (already per layer).
--
--   Held      = quantity - consumed_quantity of ACTIVE reservations
--   Available = layer remaining_quantity - held by other documents - held by transfers
--
-- Run Part 1, then Part 2 (moves the open reservations of today onto layers), before
-- deploying the Phase 1 code. Part 2 prints how many rows it moved and how many it could
-- not place (stock no longer on hand): those lines need to be allocated again.

-- ===================================================================================== --
-- Part 1: table and indexes
-- ===================================================================================== --
BEGIN;

CREATE TABLE IF NOT EXISTS stock_reservations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid        NOT NULL,
  layer_id          uuid        NOT NULL REFERENCES inventory_ledger_entries (id),
  item_id           uuid        NOT NULL,
  warehouse_id      uuid        NOT NULL,
  location_id       uuid,
  batch_no          text,
  serial_no         text,
  expiry_date       date,
  date_received     date,
  prod_date         date,
  unit_cost         numeric(18, 6) NOT NULL DEFAULT 0,
  document_type     text        NOT NULL CHECK (document_type IN ('SALES_ORDER', 'DEBIT_NOTE', 'ITEM_JOURNAL')),
  document_id       uuid        NOT NULL,
  document_line_id  uuid        NOT NULL,
  quantity          numeric(18, 6) NOT NULL CHECK (quantity > 0),
  consumed_quantity numeric(18, 6) NOT NULL DEFAULT 0 CHECK (consumed_quantity >= 0),
  status            text        NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CONSUMED', 'RELEASED')),
  created_at        timestamptz NOT NULL DEFAULT NOW(),
  updated_at        timestamptz NOT NULL DEFAULT NOW(),
  consumed_at       timestamptz,
  CONSTRAINT stock_reservations_consumed_le_quantity CHECK (consumed_quantity <= quantity + 0.000001)
);

-- Holds on a layer (availability)
CREATE INDEX IF NOT EXISTS ix_stock_reservations_layer_active
  ON stock_reservations (company_id, layer_id)
  WHERE status = 'ACTIVE';

-- Holds of a document line (load / save / ship)
CREATE INDEX IF NOT EXISTS ix_stock_reservations_line
  ON stock_reservations (company_id, document_type, document_line_id);

CREATE INDEX IF NOT EXISTS ix_stock_reservations_document
  ON stock_reservations (company_id, document_type, document_id);

-- Holds per item / warehouse (stock position)
CREATE INDEX IF NOT EXISTS ix_stock_reservations_item_wh_active
  ON stock_reservations (company_id, item_id, warehouse_id)
  WHERE status = 'ACTIVE';

-- Open stock layers of an item in a warehouse (every allocation modal)
CREATE INDEX IF NOT EXISTS ix_ile_open_layers
  ON inventory_ledger_entries (company_id, item_id, warehouse_id, posting_date, created_at)
  WHERE direction = 'IN' AND remaining_quantity > 0;

COMMIT;

-- ===================================================================================== --
-- Part 2: move today's open reservations onto stock layers
-- ===================================================================================== --
-- Old holds point at purchase-order stock rows (inventory_allocations without a ledger
-- layer). Each is placed on the open layers received for the same PO line with the same
-- location, batch and serial (oldest first), within what those layers still have free.
DO $$
DECLARE
  h record;
  l record;
  free numeric;
  take numeric;
  left_qty numeric;
  moved int := 0;
  unplaced int := 0;
BEGIN
  FOR h IN
    SELECT ia.id,
           ia.company_id,
           ia.item_id,
           ia.warehouse_id,
           ia.allocated_quantity,
           src.purchase_order_line_id,
           COALESCE(ia.warehouse_location_id, src.warehouse_location_id) AS location_id,
           NULLIF(BTRIM(COALESCE(ia.batch_no, src.batch_no)), '') AS batch_no,
           NULLIF(BTRIM(COALESCE(ia.serial_no, ia.bin_code, src.serial_no, src.bin_code)), '') AS serial_no,
           CASE
             WHEN ia.sales_order_line_id IS NOT NULL THEN 'SALES_ORDER'
             WHEN ia.debit_note_line_id IS NOT NULL THEN 'DEBIT_NOTE'
             ELSE 'ITEM_JOURNAL'
           END AS document_type,
           COALESCE(sol.sales_order_id, dnl.debit_note_id, jel.journal_id) AS document_id,
           COALESCE(ia.sales_order_line_id, ia.debit_note_line_id, ia.journal_line_id) AS document_line_id
      FROM inventory_allocations ia
      JOIN inventory_allocations src ON src.id = ia.source_allocation_id AND src.company_id = ia.company_id
      LEFT JOIN sales_order_lines sol ON sol.id = ia.sales_order_line_id
      LEFT JOIN debit_note_lines dnl ON dnl.id = ia.debit_note_line_id
      LEFT JOIN debit_notes dn ON dn.id = dnl.debit_note_id
      LEFT JOIN journal_entry_lines jel ON jel.id = ia.journal_line_id
      LEFT JOIN journal_entries je ON je.id = jel.journal_id
     WHERE ia.status = 'ACTIVE'
       AND ia.outbound_entry_id IS NULL
       AND ia.inbound_entry_id IS NULL
       AND ia.source_allocation_id IS NOT NULL
       AND (
             -- open sales order lines
             (ia.sales_order_line_id IS NOT NULL AND COALESCE(sol.is_deleted, false) = false
                AND COALESCE(sol.quantity_shipped, 0) < sol.quantity)
             -- debit notes not shipped yet
          OR (ia.debit_note_line_id IS NOT NULL AND COALESCE(dnl.is_deleted, false) = false
                AND COALESCE(dn.is_dispatched, false) = false AND COALESCE(dn.is_posted, false) = false)
             -- unposted negative item journal lines
          OR (ia.journal_line_id IS NOT NULL AND COALESCE(je.is_posted, false) = false
                AND COALESCE(jel.credit, 0) > COALESCE(jel.debit, 0))
           )
       AND NOT EXISTS (
             SELECT 1 FROM stock_reservations r
              WHERE r.company_id = ia.company_id
                AND r.document_line_id = COALESCE(ia.sales_order_line_id, ia.debit_note_line_id, ia.journal_line_id)
           )
     ORDER BY ia.created_at, ia.id
  LOOP
    left_qty := h.allocated_quantity;

    FOR l IN
      SELECT ile.*
        FROM inventory_ledger_entries ile
       WHERE ile.company_id = h.company_id
         AND ile.item_id = h.item_id
         AND ile.warehouse_id = h.warehouse_id
         AND ile.direction = 'IN'
         AND ile.remaining_quantity > 0
         AND (h.location_id IS NULL OR ile.location_id = h.location_id)
         AND (h.batch_no IS NULL OR ile.batch_no = h.batch_no)
         AND (h.serial_no IS NULL OR COALESCE(NULLIF(BTRIM(ile.serial_no), ''), NULLIF(BTRIM(ile.bin_code), '')) = h.serial_no)
       ORDER BY
         -- layers received on the same purchase order line first
         CASE WHEN ile.reference_type = 'PURCHASE_RECEIPT' AND ile.reference_line_id IN (
                SELECT prl.id FROM purchase_receipt_lines prl
                 WHERE prl.company_id = h.company_id AND prl.purchase_order_line_id = h.purchase_order_line_id
              ) THEN 0 ELSE 1 END,
         ile.posting_date, ile.created_at, ile.id
    LOOP
      EXIT WHEN left_qty <= 0.000001;
      SELECT l.remaining_quantity - COALESCE(SUM(r.quantity - r.consumed_quantity), 0)
        INTO free
        FROM stock_reservations r
       WHERE r.company_id = h.company_id AND r.layer_id = l.id AND r.status = 'ACTIVE';
      free := COALESCE(free, l.remaining_quantity);
      CONTINUE WHEN free <= 0.000001;
      take := LEAST(free, left_qty);

      INSERT INTO stock_reservations (
        company_id, layer_id, item_id, warehouse_id, location_id, batch_no, serial_no,
        expiry_date, date_received, prod_date, unit_cost,
        document_type, document_id, document_line_id, quantity
      ) VALUES (
        h.company_id, l.id, l.item_id, l.warehouse_id, l.location_id, l.batch_no,
        COALESCE(NULLIF(BTRIM(l.serial_no), ''), NULLIF(BTRIM(l.bin_code), '')),
        l.expiry_date, l.date_received, l.prod_date, COALESCE(l.unit_cost, 0),
        h.document_type, h.document_id, h.document_line_id, take
      );
      left_qty := left_qty - take;
      moved := moved + 1;
    END LOOP;

    IF left_qty > 0.000001 THEN
      unplaced := unplaced + 1;
      RAISE NOTICE 'Not placed: % line % (% of % left; stock no longer on hand)',
        h.document_type, h.document_line_id, left_qty, h.allocated_quantity;
    END IF;
  END LOOP;

  RAISE NOTICE 'Reservations moved onto layers: % rows. Holds that could not be fully placed: %.', moved, unplaced;
END $$;

-- Sales order lines: reserved quantity = their open holds
UPDATE sales_order_lines sol
   SET quantity_reserved = COALESCE((
         SELECT SUM(r.quantity - r.consumed_quantity)
           FROM stock_reservations r
          WHERE r.company_id = sol.company_id
            AND r.document_type = 'SALES_ORDER'
            AND r.document_line_id = sol.id
            AND r.status = 'ACTIVE'
       ), 0)
 WHERE EXISTS (
         SELECT 1 FROM stock_reservations r
          WHERE r.company_id = sol.company_id AND r.document_line_id = sol.id
       );
