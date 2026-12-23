-- scripts/sql/2026-12-23_debit_note_performance.sql
--
-- Debit Note performance: indexes (Part 1) and schema clean-up to review (Part 2).
-- Same approach as 2026-12-23_purchase_order_performance.sql.
--
-- Before Part 1, run the two checks below. Both must return no rows.
--
--   -- A. Duplicate debit note numbers inside one company (blocks the unique index)
--   SELECT company_id, debit_note_no, COUNT(*)
--     FROM debit_notes GROUP BY company_id, debit_note_no HAVING COUNT(*) > 1;
--
--   -- B. Indexes that already exist (skip any Part 1 index that duplicates one of these)
--   SELECT tablename, indexname, indexdef FROM pg_indexes
--    WHERE tablename IN ('debit_notes', 'debit_note_lines', 'debit_note_addresses', 'inventory_allocations')
--    ORDER BY tablename, indexname;


-- =====================================================================================
-- PART 1: indexes (safe to run; only adds indexes)
-- =====================================================================================

-- debit_notes ---------------------------------------------------------------------------

-- Each company has its own debit note number sequence: a number may repeat across
-- companies but never inside one. Also serves look-ups by number.
CREATE UNIQUE INDEX IF NOT EXISTS uq_debit_notes_company_no
    ON debit_notes (company_id, debit_note_no);

-- Open (unposted) list, default sort by number. Matches the list query's WHERE.
CREATE INDEX IF NOT EXISTS idx_dn_open_listing
    ON debit_notes (company_id, debit_note_no DESC)
    WHERE is_posted = false;

-- Open list sorted / filtered by the DN date column (invoice_date)
CREATE INDEX IF NOT EXISTS idx_dn_open_invoice_date
    ON debit_notes (company_id, invoice_date DESC)
    WHERE is_posted = false;

-- Supplier screens and ledgers: debit notes of one supplier
CREATE INDEX IF NOT EXISTS idx_dn_company_supplier
    ON debit_notes (company_id, supplier_id);

-- Debit notes applied to a purchase invoice
CREATE INDEX IF NOT EXISTS idx_dn_apply_to_pi
    ON debit_notes (apply_to_pi_id)
    WHERE apply_to_pi_id IS NOT NULL;

-- debit_note_lines ----------------------------------------------------------------------

-- Lines of a note in order. There is no index on debit_note_id at all today: every
-- lines query, and every cascade delete of a note, reads the whole table.
CREATE INDEX IF NOT EXISTS idx_dnl_note_line_no
    ON debit_note_lines (debit_note_id, line_no)
    WHERE is_deleted = false;

-- Returned quantity per purchase invoice line / purchase order line
CREATE INDEX IF NOT EXISTS idx_dnl_pi_line
    ON debit_note_lines (purchase_invoice_line_id)
    WHERE purchase_invoice_line_id IS NOT NULL;

-- Also lets deleting a purchase order line check this foreign key quickly
CREATE INDEX IF NOT EXISTS idx_dnl_po_line
    ON debit_note_lines (purchase_order_line_id)
    WHERE purchase_order_line_id IS NOT NULL;

-- Item history (activity, returns per item)
CREATE INDEX IF NOT EXISTS idx_dnl_company_item
    ON debit_note_lines (company_id, item_id)
    WHERE item_id IS NOT NULL;

-- debit_note_addresses ------------------------------------------------------------------

-- Addresses of a note (no index on the foreign key today)
CREATE INDEX IF NOT EXISTS idx_dna_note_type
    ON debit_note_addresses (debit_note_id, address_type);

-- inventory_allocations (the stock the debit note returns) ------------------------------

-- Return allocations of a debit note line
CREATE INDEX IF NOT EXISTS idx_ia_dn_line
    ON inventory_allocations (debit_note_line_id)
    WHERE debit_note_line_id IS NOT NULL;

-- "Already returned" totals: SUM of active rows pointing at a received allocation.
-- Used for every allocation row when a debit note opens and on every save.
CREATE INDEX IF NOT EXISTS idx_ia_source_active
    ON inventory_allocations (source_allocation_id)
    INCLUDE (allocated_quantity)
    WHERE source_allocation_id IS NOT NULL AND status = 'ACTIVE';

-- Received stock that can be returned (the de-allocation modal's list)
CREATE INDEX IF NOT EXISTS idx_ia_returnable_stock
    ON inventory_allocations (company_id, item_id, warehouse_id, created_at)
    WHERE status = 'ACTIVE' AND debit_note_line_id IS NULL;

ANALYZE debit_notes;
ANALYZE debit_note_lines;
ANALYZE debit_note_addresses;
ANALYZE inventory_allocations;


-- =====================================================================================
-- PART 2: schema clean-up — review first, run one statement at a time.
-- Everything here is commented out on purpose.
-- =====================================================================================

-- 2.1 Validate constraints created NOT VALID (existing rows were never checked).
--     Runs a check of the existing rows; fails and changes nothing if a row breaks it.
-- ALTER TABLE debit_note_addresses VALIDATE CONSTRAINT debit_note_addresses_address_type_check;
-- ALTER TABLE debit_note_lines     VALIDATE CONSTRAINT debit_note_lines_purchase_order_line_id_fkey;

-- 2.2 One address of each type per note (the screen treats them that way).
--     Check first:
--     SELECT debit_note_id, address_type, COUNT(*) FROM debit_note_addresses
--      GROUP BY 1, 2 HAVING COUNT(*) > 1;
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_dna_note_type ON debit_note_addresses (debit_note_id, address_type);
-- DROP INDEX IF EXISTS idx_dna_note_type;   -- the unique index replaces it

-- 2.3 Missing foreign keys (added NOT VALID: no lock-heavy check of old rows).
--     Check the referenced table names in your schema before running.
-- ALTER TABLE debit_note_lines ADD CONSTRAINT debit_note_lines_purchase_invoice_line_id_fkey
--   FOREIGN KEY (purchase_invoice_line_id) REFERENCES purchase_invoice_lines (id) NOT VALID;
-- ALTER TABLE debit_note_lines ADD CONSTRAINT debit_note_lines_company_id_fkey
--   FOREIGN KEY (company_id) REFERENCES companies (id) NOT VALID;
-- ALTER TABLE debit_notes ADD CONSTRAINT debit_notes_company_id_fkey
--   FOREIGN KEY (company_id) REFERENCES companies (id) NOT VALID;

-- 2.4 Basic value checks
-- ALTER TABLE debit_note_lines ADD CONSTRAINT chk_dnl_quantity_non_negative
--   CHECK (quantity >= 0 AND COALESCE(returned_quantity, 0) >= 0) NOT VALID;

-- 2.5 Legacy columns that duplicate newer ones. Search the code for each name first
--     (they are not written by the current save):
--       debit_note_lines.tax_percent  -> vat_percent
--       debit_note_lines.tax_amount   -> vat_amount
--       debit_note_lines.line_total   -> gross_amount
--       debit_notes.debit_notes       (numeric, unused name)
-- ALTER TABLE debit_note_lines DROP COLUMN IF EXISTS tax_percent;
-- ALTER TABLE debit_note_lines DROP COLUMN IF EXISTS tax_amount;
-- ALTER TABLE debit_note_lines DROP COLUMN IF EXISTS line_total;
-- ALTER TABLE debit_notes      DROP COLUMN IF EXISTS debit_notes;

-- 2.6 cancelled_quantity has no default while returned_quantity defaults to 0
-- UPDATE debit_note_lines SET cancelled_quantity = 0 WHERE cancelled_quantity IS NULL;
-- ALTER TABLE debit_note_lines ALTER COLUMN cancelled_quantity SET DEFAULT 0;
