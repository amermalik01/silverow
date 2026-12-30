-- scripts/sql/2026-12-30_fa_partial_runs.sql
-- Fixed Assets depreciation: a month can now have several posted runs. Assets added (or
-- brought up to date) after a month was run are posted in a further run for that month.
-- Each asset is still depreciated once per month (fa_depreciation_entries_asset_period_uq).
-- Only one draft run per month. The app applies this on first use too (fa-schema.ts).

DROP INDEX IF EXISTS fa_depreciation_runs_period_uq;
CREATE UNIQUE INDEX IF NOT EXISTS fa_depreciation_runs_draft_uq
  ON fa_depreciation_runs (company_id, period_start) WHERE status = 'DRAFT';
CREATE INDEX IF NOT EXISTS fa_depreciation_runs_period_idx
  ON fa_depreciation_runs (company_id, period_start);
