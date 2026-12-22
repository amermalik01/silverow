// lib/services/fixed-assets/fa-revaluation-schema.ts
//
// Asset revaluation (IAS 16 revaluation model) — schema changes. Applied by
// ensureFixedAssetSchema() (fa-schema.ts) once per server process; the same SQL is in
// scripts/sql/2026-12-22_fa_revaluation.sql. Every statement is idempotent.
//
// fa_assets gains:
//   revaluation_amount   net revaluation added to the asset's gross carrying amount (can be < 0)
//   revaluation_reserve  this asset's balance in the revaluation surplus (equity)
//   revaluation_loss     revaluation decreases taken to profit & loss (reversed first by later increases)
//   last_revaluation_date
//   reval_base / reval_months  straight-line restart: after a revaluation the carrying amount less
//                              residual is spread over the remaining months
//   net_book_value       now purchase_cost + revaluation_amount − accumulated_depreciation
//
// New tables:
//   fa_revaluations       the revaluation document (draft → posted)
//   fa_revaluation_lines  one line per asset, with the G/L split frozen at posting

export const FA_REVALUATION_SCHEMA_SQL = `
ALTER TABLE fa_assets
  ADD COLUMN IF NOT EXISTS revaluation_amount numeric(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS revaluation_reserve numeric(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS revaluation_loss numeric(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_revaluation_date date,
  ADD COLUMN IF NOT EXISTS reval_base numeric(18,2),
  ADD COLUMN IF NOT EXISTS reval_months integer;

-- Book value and the cost checks include the revaluation
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'fa_assets' AND column_name = 'net_book_value'
       AND generation_expression ILIKE '%revaluation_amount%'
  ) THEN
    ALTER TABLE fa_assets DROP COLUMN IF EXISTS net_book_value;
    ALTER TABLE fa_assets ADD COLUMN net_book_value numeric(18,2)
      GENERATED ALWAYS AS (purchase_cost + revaluation_amount - accumulated_depreciation) STORED;
    ALTER TABLE fa_assets DROP CONSTRAINT IF EXISTS fa_assets_accum_le_cost;
    ALTER TABLE fa_assets ADD CONSTRAINT fa_assets_accum_le_cost
      CHECK (accumulated_depreciation <= purchase_cost + revaluation_amount);
    ALTER TABLE fa_assets DROP CONSTRAINT IF EXISTS fa_assets_carrying_nonneg;
    ALTER TABLE fa_assets ADD CONSTRAINT fa_assets_carrying_nonneg
      CHECK (purchase_cost + revaluation_amount >= 0);
  END IF;
END $$;

-- History events
ALTER TABLE fa_asset_history DROP CONSTRAINT IF EXISTS fa_asset_history_event_type_check;
ALTER TABLE fa_asset_history ADD CONSTRAINT fa_asset_history_event_type_check
  CHECK (event_type IN ('CREATED', 'UPDATED', 'TRANSFERRED', 'DEPRECIATED', 'DEPRECIATION_REVERSED',
                        'DISPOSED', 'DISPOSAL_CANCELLED', 'REVALUED'));

CREATE TABLE IF NOT EXISTS fa_revaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  revaluation_no text NOT NULL,
  revaluation_date date NOT NULL,
  method text NOT NULL DEFAULT 'FAIR_VALUE'
    CHECK (method IN ('FAIR_VALUE', 'MARKET_VALUE', 'INDEXATION', 'PROFESSIONAL_VALUATION')),
  -- Revaluation surplus (equity) account credited / debited
  surplus_account_id uuid,
  -- Optional P&L account for decreases beyond the surplus (and their later reversal);
  -- when empty the category's Disposal Loss / Disposal Gain accounts are used
  pl_account_id uuid,
  remarks text,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED')),
  asset_count integer NOT NULL DEFAULT 0,
  total_book_value numeric(18,2) NOT NULL DEFAULT 0,
  total_revalued_value numeric(18,2) NOT NULL DEFAULT 0,
  total_change numeric(18,2) NOT NULL DEFAULT 0,
  journal_entry_id uuid,
  journal_entry_no text,
  created_by uuid,
  created_by_name text,
  posted_by uuid,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_revaluations_no_uq ON fa_revaluations (company_id, revaluation_no);
CREATE INDEX IF NOT EXISTS fa_revaluations_date_idx ON fa_revaluations (company_id, revaluation_date DESC);

CREATE TABLE IF NOT EXISTS fa_revaluation_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  revaluation_id uuid NOT NULL REFERENCES fa_revaluations(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES fa_assets(id),
  line_no integer NOT NULL DEFAULT 0,
  book_value numeric(18,2) NOT NULL DEFAULT 0,
  revalued_value numeric(18,2) NOT NULL CHECK (revalued_value >= 0),
  change_amount numeric(18,2) NOT NULL DEFAULT 0,
  -- frozen at posting
  cost_at numeric(18,2),
  accumulated_at numeric(18,2),
  to_surplus numeric(18,2) NOT NULL DEFAULT 0,
  from_surplus numeric(18,2) NOT NULL DEFAULT 0,
  to_pl numeric(18,2) NOT NULL DEFAULT 0,
  pl_reversed numeric(18,2) NOT NULL DEFAULT 0,
  months_remaining integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_revaluation_lines_asset_uq ON fa_revaluation_lines (revaluation_id, asset_id);
CREATE INDEX IF NOT EXISTS fa_revaluation_lines_asset_idx ON fa_revaluation_lines (asset_id);
`;
