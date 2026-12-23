-- scripts/sql/2026-12-23_sales_order_performance.sql
--
-- Sales Order performance: indexes (Part 1) and schema clean-up to review (Part 2).
-- Same approach as the purchase order and debit note scripts.
--
-- Before Part 1, list the indexes that already exist and skip any Part 1 index that
-- duplicates one (especially on inventory_allocations):
--
--   SELECT tablename, indexname, indexdef FROM pg_indexes
--    WHERE tablename IN ('sales_orders', 'sales_order_lines', 'sales_order_addresses', 'inventory_allocations')
--    ORDER BY tablename, indexname;
--
-- Already in place and kept: uq_sales_orders UNIQUE (company_id, order_no) — each company
-- has its own order number sequence; numbers may repeat across companies, never inside one.


-- =====================================================================================
-- PART 1: indexes (safe to run; only adds indexes)
-- =====================================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- sales_orders ----------------------------------------------------------------------------

-- Open (unposted) list, default sort by number. The list query must compare the status
-- as `status <> 'completed'` (not status::text) to use these; the code update does that.
CREATE INDEX IF NOT EXISTS idx_so_open_listing
    ON sales_orders (company_id, order_no DESC)
    WHERE is_posted = false AND status <> 'completed';

-- Open list sorted / filtered by order date or posting date
CREATE INDEX IF NOT EXISTS idx_so_open_order_date
    ON sales_orders (company_id, order_date DESC)
    WHERE is_posted = false AND status <> 'completed';

CREATE INDEX IF NOT EXISTS idx_so_open_posting_date
    ON sales_orders (company_id, posting_date DESC)
    WHERE is_posted = false AND status <> 'completed';

-- Customer card / customer filter, per company (replaces idx_sales_orders_customer below)
CREATE INDEX IF NOT EXISTS idx_so_company_customer
    ON sales_orders (company_id, customer_id);

-- Orders converted from a quote
CREATE INDEX IF NOT EXISTS idx_so_sales_quote
    ON sales_orders (sales_quote_id)
    WHERE sales_quote_id IS NOT NULL;

-- Global "contains" search: one expression over the searchable text columns. The list
-- query must use exactly this expression (the code update does).
CREATE INDEX IF NOT EXISTS idx_so_search_trgm
    ON sales_orders USING gin (
      (COALESCE(order_no, '') || ' ' || COALESCE(customer_no, '') || ' ' || COALESCE(customer_name, '') || ' ' ||
       COALESCE(cust_order_no, '') || ' ' || COALESCE(reference, '') || ' ' || COALESCE(sales_quote_no, ''))
      gin_trgm_ops
    );

-- sales_order_lines -----------------------------------------------------------------------

-- Lines of an order in order (the existing idx_sales_order_lines_order has no line_no and
-- also covers deleted lines)
CREATE INDEX IF NOT EXISTS idx_sol_order_line_no
    ON sales_order_lines (sales_order_id, line_no)
    WHERE is_deleted = false;

-- Item history / item activity, per company (replaces idx_sales_order_lines_item)
CREATE INDEX IF NOT EXISTS idx_sol_company_item
    ON sales_order_lines (company_id, item_id)
    WHERE item_id IS NOT NULL;

-- Quote → order conversion: which quote lines are already ordered
CREATE INDEX IF NOT EXISTS idx_sol_quote_line
    ON sales_order_lines (sales_quote_line_id)
    WHERE sales_quote_line_id IS NOT NULL;

-- Open quantity to ship per item (back orders, availability)
CREATE INDEX IF NOT EXISTS idx_sol_open_to_ship
    ON sales_order_lines (company_id, item_id, warehouse_id)
    WHERE is_deleted = false AND quantity > COALESCE(quantity_shipped, 0);

-- sales_order_addresses -------------------------------------------------------------------

-- Addresses of an order by type (the list looks up 'primary' and 'shipping' per row)
CREATE INDEX IF NOT EXISTS idx_soa_order_type
    ON sales_order_addresses (sales_order_id, address_type);

-- inventory_allocations (stock reserved by sales order lines) -----------------------------

-- Reservations of a sales order line (loaded with every order, closed on every save)
CREATE INDEX IF NOT EXISTS idx_ia_so_line_active
    ON inventory_allocations (sales_order_line_id)
    WHERE sales_order_line_id IS NOT NULL AND status = 'ACTIVE';

-- Received stock that can be reserved (the allocation modal's batch list)
CREATE INDEX IF NOT EXISTS idx_ia_reservable_stock
    ON inventory_allocations (company_id, item_id, warehouse_id, expiry_date, created_at)
    WHERE status = 'ACTIVE'
      AND source_allocation_id IS NULL
      AND sales_order_line_id IS NULL
      AND debit_note_line_id IS NULL
      AND credit_note_line_id IS NULL;

-- (The "already reserved / returned from this batch" sums use idx_ia_source_active from the
--  debit note script: (source_allocation_id) WHERE source_allocation_id IS NOT NULL AND
--  status = 'ACTIVE'. Create it here too if you skipped that script.)
CREATE INDEX IF NOT EXISTS idx_ia_source_active
    ON inventory_allocations (source_allocation_id)
    INCLUDE (allocated_quantity)
    WHERE source_allocation_id IS NOT NULL AND status = 'ACTIVE';

ANALYZE sales_orders;
ANALYZE sales_order_lines;
ANALYZE sales_order_addresses;
ANALYZE inventory_allocations;


-- =====================================================================================
-- PART 2: clean-up — review first, run one statement at a time.
-- Everything here is commented out on purpose. Nothing here drops a column.
-- =====================================================================================

-- 2.1 Indexes replaced by Part 1 (company-scoped / partial versions)
-- DROP INDEX IF EXISTS idx_sales_orders_customer;       -- -> idx_so_company_customer
-- DROP INDEX IF EXISTS idx_sales_orders_order_date;     -- -> idx_so_open_order_date
-- DROP INDEX IF EXISTS idx_sales_order_lines_item;      -- -> idx_sol_company_item
-- DROP INDEX IF EXISTS idx_sales_order_lines_order;     -- -> idx_sol_order_line_no
-- DROP INDEX IF EXISTS idx_sales_order_addresses_order; -- -> idx_soa_order_type
-- DROP INDEX IF EXISTS idx_sales_order_addresses_company; -- never used on its own
--   Keep idx_sales_order_lines_warehouse only if warehouse screens filter lines by
--   warehouse alone; otherwise drop it too.

-- 2.2 One address of each type per order. Check first:
--     SELECT sales_order_id, address_type, COUNT(*) FROM sales_order_addresses
--      GROUP BY 1, 2 HAVING COUNT(*) > 1;
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_soa_order_type ON sales_order_addresses (sales_order_id, address_type);
-- DROP INDEX IF EXISTS idx_soa_order_type;   -- the unique index replaces it

-- 2.3 Order VAT stored empty. Saving writes NULL to sales_orders.vat_amount (the form sends
--     tax_amount, the schema drops vat_amount). After the code fix, refill it from the lines:
-- UPDATE sales_orders so
--    SET vat_amount = t.vat
--   FROM (SELECT sales_order_id, COALESCE(SUM(vat_amount), 0) AS vat
--           FROM sales_order_lines WHERE is_deleted = false GROUP BY sales_order_id) t
--  WHERE so.id = t.sales_order_id AND so.vat_amount IS NULL;

-- 2.4 Reservation rows closed by saves. Every save closes the order's reservations and
--     inserts new ones, so CLOSED rows pile up. See how many first:
--     SELECT COUNT(*) FROM inventory_allocations
--      WHERE status = 'CLOSED' AND sales_order_line_id IS NOT NULL
--        AND source_allocation_id IS NOT NULL AND outbound_entry_id IS NULL AND inbound_entry_id IS NULL;
--     Rows closed by a save are only old drafts. Rows closed by a dispatch record what was
--     reserved for a shipment, so this keeps rows of lines that shipped anything:
-- DELETE FROM inventory_allocations ia
--  USING sales_order_lines sol
--  WHERE sol.id = ia.sales_order_line_id
--    AND ia.status = 'CLOSED'
--    AND ia.source_allocation_id IS NOT NULL
--    AND ia.outbound_entry_id IS NULL AND ia.inbound_entry_id IS NULL
--    AND COALESCE(sol.quantity_shipped, 0) = 0;

-- 2.5 Missing foreign keys (NOT VALID: no lock-heavy check of old rows). Check the
--     referenced table names in your schema before running.
-- ALTER TABLE sales_order_lines ADD CONSTRAINT sales_order_lines_sales_quote_line_id_fkey
--   FOREIGN KEY (sales_quote_line_id) REFERENCES sales_quote_lines (id) ON DELETE SET NULL NOT VALID;
-- ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_customer_id_fkey
--   FOREIGN KEY (customer_id) REFERENCES parties (id) NOT VALID;
-- ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_company_id_fkey
--   FOREIGN KEY (company_id) REFERENCES companies (id) NOT VALID;

-- 2.6 Basic value checks
-- ALTER TABLE sales_order_lines ADD CONSTRAINT chk_sol_quantities
--   CHECK (quantity >= 0
--          AND COALESCE(quantity_shipped, 0) >= 0
--          AND COALESCE(quantity_shipped, 0) <= quantity
--          AND COALESCE(quantity_invoiced, 0) <= quantity) NOT VALID;

-- 2.7 Column to review (do NOT drop without searching the code first — the debit note
--     posting broke on a dropped column): sales_order_lines.line_amount looks like a
--     duplicate of net_amount, and discount_amount / vat_amount are numeric(18,2) while
--     the other line amounts are numeric(18,6).
