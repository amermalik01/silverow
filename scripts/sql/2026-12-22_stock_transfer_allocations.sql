-- scripts/sql/2026-12-22_stock_transfer_allocations.sql
--
-- Stock Transfer: the stock picked in the allocation modal is saved with the draft and is
-- what posting moves (stock ledger layers). The app also creates this on first use.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.transfer_line_allocations (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL,
  transfer_id TEXT NOT NULL,
  transfer_line_id TEXT NOT NULL,
  inbound_entry_id TEXT NOT NULL,          -- inventory_ledger_entries.id (IN layer)
  location_id TEXT,
  batch_no TEXT,
  bin_code TEXT,
  expiry_date DATE,
  date_received DATE,
  prod_date DATE,
  quantity NUMERIC(18,6) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(18,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS transfer_line_allocations_transfer_idx
  ON public.transfer_line_allocations (company_id, transfer_id);

CREATE INDEX IF NOT EXISTS transfer_line_allocations_layer_idx
  ON public.transfer_line_allocations (company_id, inbound_entry_id);
