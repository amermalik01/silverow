-- scripts/sql/2026-12-23_purchase_order_performance.sql
--
-- Purchase Orders: indexes and clean-up for speed. NOT run by the app.
--
-- Part 1 (indexes) is safe to run on a live database. CREATE INDEX CONCURRENTLY does not block
-- writes but cannot run inside a transaction: run each statement on its own (psql runs them one
-- by one; in pgAdmin run them one at a time, not as a single script with BEGIN/COMMIT).
--
-- Part 2 (clean-up) changes defaults / drops duplicates. Read each note first; take a backup.
--
-- Afterwards run:  ANALYZE purchase_orders, purchase_order_lines, purchase_order_addresses,
--                  inventory_allocations, purchase_receipts, purchase_receipt_lines;

-- =========================================================================================
-- Part 1 — indexes
-- =========================================================================================

-- purchase_order_lines has NO index on purchase_order_id: every order open, save, receipt,
-- the /lines endpoint and ON DELETE CASCADE scan the whole table. The most important one.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pol_order_line_no
  ON public.purchase_order_lines (purchase_order_id, line_no)
  WHERE is_deleted = false;

-- Lines of an item / warehouse (item activity, receipts, stock reports)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pol_company_item
  ON public.purchase_order_lines (company_id, item_id)
  WHERE item_id IS NOT NULL AND is_deleted = false;

-- Addresses of an order (form load and the listing joins primary + shipping per row)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_poa_order_type
  ON public.purchase_order_addresses (purchase_order_id, address_type);

-- Order number: unique per company (also speeds look-ups by number)
-- If this fails, there are duplicate numbers to fix first:
--   SELECT company_id, order_no, COUNT(*) FROM purchase_orders GROUP BY 1, 2 HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_purchase_orders_company_order_no
  ON public.purchase_orders (company_id, order_no);

-- The open-orders listing (not completed, not invoiced), newest numbers first
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_po_open_listing
  ON public.purchase_orders (company_id, order_no DESC)
  WHERE is_invoiced = false AND status <> 'completed';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_po_open_order_date
  ON public.purchase_orders (company_id, order_date DESC)
  WHERE is_invoiced = false AND status <> 'completed';

-- Orders of a supplier (party card, supplier filters, rebates)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_po_company_supplier
  ON public.purchase_orders (company_id, supplier_id, order_date DESC);

-- "Contains" search on number / supplier / reference (ILIKE '%text%') needs trigram indexes.
-- Requires the pg_trgm extension (needs a superuser or the database owner once).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_po_search_trgm
  ON public.purchase_orders
  USING gin ((COALESCE(order_no, '') || ' ' || COALESCE(supplier_name, '') || ' ' || COALESCE(supplier_no, '') || ' ' ||
              COALESCE(reference, '') || ' ' || COALESCE(previous_code, '')) gin_trgm_ops);

-- Stock allocations of PO lines (form load, save, receipt). Adjust if the table already has it.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ia_po_line_active
  ON public.inventory_allocations (purchase_order_line_id)
  WHERE status = 'ACTIVE' AND source_allocation_id IS NULL AND sales_order_line_id IS NULL;

-- Receipts of an order and their lines
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pr_order
  ON public.purchase_receipts (purchase_order_id) WHERE purchase_order_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pr_company_date
  ON public.purchase_receipts (company_id, receipt_date DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_prl_receipt
  ON public.purchase_receipt_lines (purchase_receipt_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_prl_po_line
  ON public.purchase_receipt_lines (purchase_order_line_id) WHERE purchase_order_line_id IS NOT NULL;

-- =========================================================================================
-- Part 2 — clean-up (review each one)
-- =========================================================================================

-- 2a. Two identical unique indexes on (company_id, purchase_invoice_no): every insert / update
--     maintains both. Keep one.
-- DROP INDEX CONCURRENTLY IF EXISTS public.idx_purchase_orders_company_invoice_no;

-- 2b. Duplicate foreign keys: each insert checks the same parent row twice.
-- ALTER TABLE public.purchase_receipts       DROP CONSTRAINT IF EXISTS fk_receipt_po;
-- ALTER TABLE public.purchase_receipt_lines  DROP CONSTRAINT IF EXISTS fk_receipt_line_header;
-- ALTER TABLE public.purchase_receipt_lines  DROP CONSTRAINT IF EXISTS fk_receipt_line_item;
-- ALTER TABLE public.purchase_receipt_lines  DROP CONSTRAINT IF EXISTS fk_receipt_line_po_line;
-- ALTER TABLE public.purchase_receipt_lines  DROP CONSTRAINT IF EXISTS fk_receipt_line_warehouse;

-- 2c. approved_at / closed_at / cancelled_at default to now(), so every new order looks
--     approved, closed and cancelled at creation. Make them empty until it happens.
-- ALTER TABLE public.purchase_orders ALTER COLUMN approved_at  DROP DEFAULT;
-- ALTER TABLE public.purchase_orders ALTER COLUMN closed_at    DROP DEFAULT;
-- ALTER TABLE public.purchase_orders ALTER COLUMN cancelled_at DROP DEFAULT;
--  (optionally clear the wrong values:)
-- UPDATE public.purchase_orders SET closed_at = NULL    WHERE status::text NOT IN ('completed', 'closed');
-- UPDATE public.purchase_orders SET cancelled_at = NULL WHERE status::text <> 'cancelled';

-- 2d. Unused copies on purchase_order_lines (the app uses vat_percent / vat_amount / gross_amount):
--     tax_percent, tax_amount, line_total. Check nothing reads them, then:
-- ALTER TABLE public.purchase_order_lines DROP COLUMN tax_percent, DROP COLUMN tax_amount, DROP COLUMN line_total;

-- 2e. purchase_order_allocations is not used by the code (allocations live in
--     inventory_allocations). Confirm it is empty / unused before dropping:
-- SELECT COUNT(*) FROM public.purchase_order_allocations;
-- DROP TABLE public.purchase_order_allocations;
