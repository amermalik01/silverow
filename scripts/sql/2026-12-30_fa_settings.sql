-- scripts/sql/2026-12-30_fa_settings.sql
-- Fixed Assets settings, one row per company (Setup › Fixed Assets › Settings).
-- first_depreciation_month: PURCHASE_MONTH (a full month in the month bought, the default)
--                           or NEXT_MONTH (depreciation starts the month after purchase).
-- The app also creates this table on first use (lib/services/fixed-assets/fa-schema.ts).

CREATE TABLE IF NOT EXISTS fa_settings (
  company_id uuid PRIMARY KEY,
  first_depreciation_month text NOT NULL DEFAULT 'PURCHASE_MONTH'
    CHECK (first_depreciation_month IN ('PURCHASE_MONTH', 'NEXT_MONTH')),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
