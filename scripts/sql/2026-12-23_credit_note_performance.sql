-- scripts/sql/2026-12-23_credit_note_performance.sql
--
-- Credit Note (sales return) performance: indexes (Part 1) and clean-up to review (Part 2).
-- Same approach as the purchase order, debit note and sales order scripts.
--
-- Before Part 1, run these checks:
--
--   -- A. Existing indexes (skip any Part 1 index that duplicates one)
--   SELECT tablename, indexname, indexdef FROM pg_indexes
--    WHERE tablename IN ('credit_notes', 'credit_note_lines', 'credit_note_addresses', 'inventory_allocations')
--    ORDER BY tablename, indexname;
--
--   -- B. Does inventory_allocations have a sales_invoice_line_id column? The credit note
--   --    allocation save reads it. No row back = the column is missing and that save fails.
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'inventory_allocations' AND column_name = 'sales_invoice_line_id';
--
-- Already in place and kept: uq_credit_notes_no UNIQUE (company_id, credit_note_no) — each
-- company has its own credit note number sequence; numbers may repeat across companies,
-- never inside one.


-- =====================================================================================
-- PART 1: indexes (safe to run; only adds indexes)
-- =====================================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- credit_notes ----------------------------------------------------------------------------

-- Open (unposted) list, default sort by number. The list query must compare the status as
-- `status <> 'completed'` (not status::text) to use these; the code update does that.
CREATE INDEX IF NOT EXISTS idx_cn_open_listing
    ON credit_notes (company_id, credit_note_no DESC)
    WHERE is_posted = false AND status <> 'completed';

CREATE INDEX IF NOT EXISTS idx_cn_open_date
    ON credit_notes (company_id, credit_note_date DESC)
    WHERE is_posted = false AND status <> 'completed';

CREATE INDEX IF NOT EXISTS idx_cn_open_posting_date
    ON credit_notes (company_id, posting_date DESC)
    WHERE is_posted = false AND status <> 'completed';

-- Posted credit notes list
CREATE INDEX IF NOT EXISTS idx_cn_posted_listing
    ON credit_notes (company_id, posted_at DESC)
    WHERE is_posted = true;

-- Customer card / customer filter, per company
CREATE INDEX IF NOT EXISTS idx_cn_company_customer
    ON credit_notes (company_id, customer_id);

-- Credit notes of a sales invoice (the invoice's "already credited" check)
CREATE INDEX IF NOT EXISTS idx_cn_sales_invoice
    ON credit_notes (sales_invoice_id)
    WHERE sales_invoice_id IS NOT NULL;

-- Global "contains" search: one expression over the searchable text columns. The list
-- query must use exactly this expression (the code update does).
CREATE INDEX IF NOT EXISTS idx_cn_search_trgm
    ON credit_notes USING gin (
      (COALESCE(credit_note_no, '') || ' ' || COALESCE(sales_invoice, '') || ' ' || COALESCE(customer_no, '') || ' ' ||
       COALESCE(customer_name, '') || ' ' || COALESCE(cust_return_no, '') || ' ' || COALESCE(cust_order_no, '') || ' ' ||
       COALESCE(reference, ''))
      gin_trgm_ops
    );

-- credit_note_lines -----------------------------------------------------------------------

-- Lines of a credit note in order (the existing idx_credit_note_lines_note has no line_no
-- and also covers deleted lines)
CREATE INDEX IF NOT EXISTS idx_cnl_note_line_no
    ON credit_note_lines (credit_note_id, line_no)
    WHERE is_deleted = false;

-- Item history, per company (replaces idx_credit_note_lines_item)
CREATE INDEX IF NOT EXISTS idx_cnl_company_item
    ON credit_note_lines (company_id, item_id)
    WHERE item_id IS NOT NULL;

-- Quantity already credited per invoice line (stops crediting more than was sold)
CREATE INDEX IF NOT EXISTS idx_cnl_invoice_line
    ON credit_note_lines (sales_invoice_line_id)
    WHERE sales_invoice_line_id IS NOT NULL AND is_deleted = false;

-- credit_note_addresses -------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_cna_note_type
    ON credit_note_addresses (credit_note_id, address_type);

-- inventory_allocations (stock coming back on a credit note) ------------------------------

-- Return rows of a credit note line (loaded with every note, rewritten on save, read by
-- the receipt)
CREATE INDEX IF NOT EXISTS idx_ia_cn_line
    ON inventory_allocations (credit_note_line_id)
    WHERE credit_note_line_id IS NOT NULL;

-- "Already returned from this shipment row" sums use idx_ia_source_active (from the debit
-- note script). Created here too in case that script was skipped.
CREATE INDEX IF NOT EXISTS idx_ia_source_active
    ON inventory_allocations (source_allocation_id)
    INCLUDE (allocated_quantity)
    WHERE source_allocation_id IS NOT NULL AND status = 'ACTIVE';

ANALYZE credit_notes;
ANALYZE credit_note_lines;
ANALYZE credit_note_addresses;
ANALYZE inventory_allocations;


-- =====================================================================================
-- PART 2: clean-up — review first, run one statement at a time.
-- Everything here is commented out on purpose. Nothing here drops a column.
-- =====================================================================================

-- 2.1 Indexes replaced by Part 1
-- DROP INDEX IF EXISTS idx_credit_note_lines_item;        -- -> idx_cnl_company_item
-- DROP INDEX IF EXISTS idx_credit_note_lines_note;        -- -> idx_cnl_note_line_no
-- DROP INDEX IF EXISTS idx_credit_note_addresses_note;    -- -> idx_cna_note_type
-- DROP INDEX IF EXISTS idx_credit_note_addresses_company; -- never used on its own
--   Keep idx_credit_note_lines_warehouse only if a screen filters lines by warehouse alone.

-- 2.2 One address of each type per credit note. Check first:
--     SELECT credit_note_id, address_type, COUNT(*) FROM credit_note_addresses
--      GROUP BY 1, 2 HAVING COUNT(*) > 1;
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_cna_note_type ON credit_note_addresses (credit_note_id, address_type);
-- DROP INDEX IF EXISTS idx_cna_note_type;

-- 2.3 Posted credit note numbers unique per company too. Check first:
--     SELECT company_id, posted_credit_note_no, COUNT(*) FROM credit_notes
--      WHERE posted_credit_note_no IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*) > 1;
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_cn_company_posted_no
--   ON credit_notes (company_id, posted_credit_note_no) WHERE posted_credit_note_no IS NOT NULL;

-- 2.4 Missing foreign keys (NOT VALID: no lock-heavy check of old rows).
--     credit_notes.sales_invoice_id already points to sales_orders (a posted sales order is
--     the invoice); its lines are sales_order_lines.
-- ALTER TABLE credit_note_lines ADD CONSTRAINT credit_note_lines_sales_invoice_line_id_fkey
--   FOREIGN KEY (sales_invoice_line_id) REFERENCES sales_order_lines (id) NOT VALID;
-- ALTER TABLE credit_notes ADD CONSTRAINT credit_notes_company_id_fkey
--   FOREIGN KEY (company_id) REFERENCES companies (id) NOT VALID;

-- 2.5 Basic value checks
-- ALTER TABLE credit_note_lines ADD CONSTRAINT chk_cnl_quantities
--   CHECK (quantity >= 0
--          AND COALESCE(returned_quantity, 0) >= 0
--          AND COALESCE(returned_quantity, 0) + COALESCE(cancelled_quantity, 0) <= quantity) NOT VALID;

-- 2.6 Columns to review (do NOT drop without searching the code first):
--     credit_note_lines.line_amount duplicates net_amount; credit_notes.sales_invoice
--     duplicates the number of sales_invoice_id; credited_amount / invoiced_amount — check
--     they are written anywhere.
