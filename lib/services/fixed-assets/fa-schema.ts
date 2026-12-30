// lib/services/fixed-assets/fa-schema.ts
//
// Fixed Assets database schema. The same SQL is in scripts/sql/2026-12-21_fixed_assets.sql;
// ensureFixedAssetSchema() applies it once per server process so the module works before
// the script is run. Every statement is idempotent.
//
// Tables
//   fa_setup_lists        Locations and Departments (Setup › Fixed Assets)
//   fa_categories         Asset categories: default depreciation rules + G/L accounts
//   fa_sub_categories     Sub-categories of a category
//   fa_assets             The asset register (one row per asset, running totals)
//   fa_asset_history      Audit trail of every event on an asset
//   fa_depreciation_runs  A depreciation run for one month (draft → posted)
//   fa_depreciation_entries  One line per asset per run (the posted schedule)
//   fa_transfers          Moves between locations / departments / custodians
//   fa_disposals          Sale, scrap or write-off of an asset, with gain / loss

import { pool } from "@/lib/db";
import { FA_REVALUATION_SCHEMA_SQL } from "./fa-revaluation-schema";

export const FIXED_ASSET_SCHEMA_SQL = `
-- ---------------------------------------------------------------- setup lists
CREATE TABLE IF NOT EXISTS fa_setup_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  list_type text NOT NULL CHECK (list_type IN ('locations', 'departments')),
  code text,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_setup_lists_name_uq
  ON fa_setup_lists (company_id, list_type, lower(name));

-- ---------------------------------------------------------------- categories
CREATE TABLE IF NOT EXISTS fa_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  code text,
  name text NOT NULL,
  icon text,
  default_method text NOT NULL DEFAULT 'STRAIGHT_LINE'
    CHECK (default_method IN ('STRAIGHT_LINE', 'REDUCING_BALANCE', 'NONE')),
  default_useful_life_years numeric(6,2) NOT NULL DEFAULT 5 CHECK (default_useful_life_years > 0),
  default_residual_percent numeric(6,2) NOT NULL DEFAULT 0
    CHECK (default_residual_percent >= 0 AND default_residual_percent < 100),
  default_reducing_rate numeric(6,3) CHECK (default_reducing_rate IS NULL OR (default_reducing_rate > 0 AND default_reducing_rate <= 100)),
  -- G/L accounts used by depreciation and disposal postings
  asset_account_id uuid,
  accum_depr_account_id uuid,
  depr_expense_account_id uuid,
  disposal_gain_account_id uuid,
  disposal_loss_account_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_categories_name_uq ON fa_categories (company_id, lower(name));

CREATE TABLE IF NOT EXISTS fa_sub_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  category_id uuid NOT NULL REFERENCES fa_categories(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_sub_categories_name_uq
  ON fa_sub_categories (company_id, category_id, lower(name));

-- ---------------------------------------------------------------- assets
CREATE TABLE IF NOT EXISTS fa_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  asset_no text NOT NULL,
  name text NOT NULL,
  category_id uuid NOT NULL REFERENCES fa_categories(id),
  sub_category_id uuid REFERENCES fa_sub_categories(id) ON DELETE SET NULL,
  location_id uuid REFERENCES fa_setup_lists(id),
  department_id uuid REFERENCES fa_setup_lists(id),
  custodian_employee_id uuid,

  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'FULLY_DEPRECIATED', 'DISPOSED', 'INACTIVE')),
  is_active boolean NOT NULL DEFAULT true,

  -- acquisition (company base currency)
  purchase_date date NOT NULL,
  purchase_cost numeric(18,2) NOT NULL CHECK (purchase_cost >= 0),
  supplier_id uuid,
  invoice_no text,

  -- depreciation rules
  depreciation_method text NOT NULL DEFAULT 'STRAIGHT_LINE'
    CHECK (depreciation_method IN ('STRAIGHT_LINE', 'REDUCING_BALANCE', 'NONE')),
  useful_life_years numeric(6,2) NOT NULL CHECK (useful_life_years > 0),
  reducing_rate numeric(6,3) CHECK (reducing_rate IS NULL OR (reducing_rate > 0 AND reducing_rate <= 100)),
  residual_value numeric(18,2) NOT NULL DEFAULT 0 CHECK (residual_value >= 0),
  depreciation_start_date date NOT NULL,

  -- running totals (kept by depreciation runs and disposals)
  opening_accumulated_depreciation numeric(18,2) NOT NULL DEFAULT 0 CHECK (opening_accumulated_depreciation >= 0),
  accumulated_depreciation numeric(18,2) NOT NULL DEFAULT 0 CHECK (accumulated_depreciation >= 0),
  net_book_value numeric(18,2) GENERATED ALWAYS AS (purchase_cost - accumulated_depreciation) STORED,
  last_depreciation_date date,

  -- additional information
  serial_no text,
  model text,
  registration_no text,
  remarks text,

  disposed_on date,
  disposal_id uuid,

  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,

  CONSTRAINT fa_assets_residual_le_cost CHECK (residual_value <= purchase_cost),
  CONSTRAINT fa_assets_accum_le_cost CHECK (accumulated_depreciation <= purchase_cost)
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_assets_no_uq ON fa_assets (company_id, asset_no);
CREATE INDEX IF NOT EXISTS fa_assets_status_idx ON fa_assets (company_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS fa_assets_category_idx ON fa_assets (company_id, category_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS fa_assets_location_idx ON fa_assets (company_id, location_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS fa_assets_purchase_idx ON fa_assets (company_id, purchase_date DESC);

CREATE TABLE IF NOT EXISTS fa_asset_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  asset_id uuid NOT NULL REFERENCES fa_assets(id) ON DELETE CASCADE,
  event_type text NOT NULL
    CHECK (event_type IN ('CREATED', 'UPDATED', 'TRANSFERRED', 'DEPRECIATED', 'DEPRECIATION_REVERSED', 'DISPOSED', 'DISPOSAL_CANCELLED')),
  event_date date NOT NULL DEFAULT CURRENT_DATE,
  reference_type text,
  reference_id uuid,
  description text,
  details jsonb,
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fa_asset_history_asset_idx ON fa_asset_history (asset_id, created_at DESC);

-- ---------------------------------------------------------------- depreciation
CREATE TABLE IF NOT EXISTS fa_depreciation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  run_no text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  posting_date date NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED')),
  asset_count integer NOT NULL DEFAULT 0,
  total_amount numeric(18,2) NOT NULL DEFAULT 0,
  journal_entry_id uuid,
  journal_entry_no text,
  notes text,
  created_by uuid,
  posted_by uuid,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fa_depreciation_runs_period CHECK (period_end >= period_start)
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_depreciation_runs_no_uq ON fa_depreciation_runs (company_id, run_no);
-- a month can have several posted runs (assets added after a run are posted in a further run),
-- but only one draft (a draft is replaced when the month is run again)
CREATE UNIQUE INDEX IF NOT EXISTS fa_depreciation_runs_draft_uq ON fa_depreciation_runs (company_id, period_start) WHERE status = 'DRAFT';
CREATE INDEX IF NOT EXISTS fa_depreciation_runs_period_idx ON fa_depreciation_runs (company_id, period_start);

CREATE TABLE IF NOT EXISTS fa_depreciation_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  run_id uuid NOT NULL REFERENCES fa_depreciation_runs(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES fa_assets(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES fa_categories(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  opening_nbv numeric(18,2) NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  accumulated_after numeric(18,2) NOT NULL,
  closing_nbv numeric(18,2) NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_depreciation_entries_asset_period_uq
  ON fa_depreciation_entries (company_id, asset_id, period_start);
CREATE INDEX IF NOT EXISTS fa_depreciation_entries_run_idx ON fa_depreciation_entries (run_id);
CREATE INDEX IF NOT EXISTS fa_depreciation_entries_posted_idx
  ON fa_depreciation_entries (company_id, period_end) WHERE status = 'POSTED';

-- ---------------------------------------------------------------- transfers
CREATE TABLE IF NOT EXISTS fa_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  transfer_no text NOT NULL,
  transfer_date date NOT NULL,
  asset_id uuid NOT NULL REFERENCES fa_assets(id),
  from_location_id uuid REFERENCES fa_setup_lists(id),
  to_location_id uuid REFERENCES fa_setup_lists(id),
  from_department_id uuid REFERENCES fa_setup_lists(id),
  to_department_id uuid REFERENCES fa_setup_lists(id),
  from_custodian_id uuid,
  to_custodian_id uuid,
  reason text NOT NULL,
  notes text,
  book_value numeric(18,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'CANCELLED')),
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_transfers_no_uq ON fa_transfers (company_id, transfer_no);
CREATE INDEX IF NOT EXISTS fa_transfers_asset_idx ON fa_transfers (asset_id, transfer_date DESC);
CREATE INDEX IF NOT EXISTS fa_transfers_date_idx ON fa_transfers (company_id, transfer_date DESC);

-- ---------------------------------------------------------------- disposals
CREATE TABLE IF NOT EXISTS fa_disposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  disposal_no text NOT NULL,
  disposal_date date NOT NULL,
  asset_id uuid NOT NULL REFERENCES fa_assets(id),
  disposal_type text NOT NULL CHECK (disposal_type IN ('SALE', 'SCRAP', 'WRITE_OFF', 'DONATION', 'TRADE_IN')),
  disposal_to_party_id uuid,
  disposal_to_name text,
  disposal_value numeric(18,2) NOT NULL DEFAULT 0 CHECK (disposal_value >= 0),
  -- G/L account debited with the proceeds (bank or receivable); needed when value > 0
  proceeds_account_id uuid,
  -- values frozen when the disposal is posted
  cost_at_disposal numeric(18,2),
  accumulated_at_disposal numeric(18,2),
  book_value_at_disposal numeric(18,2),
  gain_loss numeric(18,2),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  journal_entry_id uuid,
  journal_entry_no text,
  notes text,
  created_by uuid,
  created_by_name text,
  posted_by uuid,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fa_disposals_no_uq ON fa_disposals (company_id, disposal_no);
CREATE UNIQUE INDEX IF NOT EXISTS fa_disposals_one_posted_uq ON fa_disposals (asset_id) WHERE status = 'POSTED';
CREATE INDEX IF NOT EXISTS fa_disposals_date_idx ON fa_disposals (company_id, disposal_date DESC);
`;

/** Number series (Setup › Module Codes). Created per company on first use. */
export const FA_SEQUENCES = {
  asset: { module: "fixed_asset", name: "Fixed Asset", prefix: "FA-", padding: 4 },
  transfer: { module: "fa_transfer", name: "Asset Transfer", prefix: "TRF-", padding: 4 },
  disposal: { module: "fa_disposal", name: "Asset Disposal", prefix: "DSP-", padding: 4 },
  depreciation: { module: "fa_depreciation", name: "Depreciation Run", prefix: "FAD-", padding: 4 },
  revaluation: { module: "fa_revaluation", name: "Asset Revaluation", prefix: "REV-", padding: 4 },
} as const;

/** Several runs a month: replaces the one-run-per-month index (scripts/sql/2026-12-30_fa_partial_runs.sql). */
export const FA_PARTIAL_RUNS_SQL = `
DROP INDEX IF EXISTS fa_depreciation_runs_period_uq;
CREATE UNIQUE INDEX IF NOT EXISTS fa_depreciation_runs_draft_uq ON fa_depreciation_runs (company_id, period_start) WHERE status = 'DRAFT';
CREATE INDEX IF NOT EXISTS fa_depreciation_runs_period_idx ON fa_depreciation_runs (company_id, period_start);
`;

/** Fixed Assets settings: one row per company (Setup › Fixed Assets › Settings). */
export const FA_SETTINGS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS fa_settings (
  company_id uuid PRIMARY KEY,
  first_depreciation_month text NOT NULL DEFAULT 'PURCHASE_MONTH'
    CHECK (first_depreciation_month IN ('PURCHASE_MONTH', 'NEXT_MONTH')),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

let ready: Promise<void> | null = null;

/** Creates the Fixed Assets tables once per server process. */
export function ensureFixedAssetSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const { rows } = await pool.query(`SELECT to_regclass('public.fa_disposals') IS NOT NULL AS ok`);
      if (!rows[0]?.ok) await pool.query(FIXED_ASSET_SCHEMA_SQL);
      // Revaluation columns / tables (fa-revaluation-schema.ts)
      const reval = await pool.query(`SELECT to_regclass('public.fa_revaluation_lines') IS NOT NULL AS ok`);
      if (!reval.rows[0]?.ok) await pool.query(FA_REVALUATION_SCHEMA_SQL);
      const runs = await pool.query(
        `SELECT to_regclass('public.fa_depreciation_runs_period_uq') IS NOT NULL OR to_regclass('public.fa_depreciation_runs_draft_uq') IS NULL AS stale`,
      );
      if (runs.rows[0]?.stale) await pool.query(FA_PARTIAL_RUNS_SQL);
      const settings = await pool.query(`SELECT to_regclass('public.fa_settings') IS NOT NULL AS ok`);
      if (!settings.rows[0]?.ok) await pool.query(FA_SETTINGS_SCHEMA_SQL);
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
