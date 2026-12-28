-- db/migrations/009_prospect_previous_code.sql
-- Prospects keep the code they had in the system they came from ("Previous Code"),
-- so a Data Migration import can match its contacts, locations and notes to them,
-- and importing the same file again updates them instead of adding them twice.
-- The prospect's own number (PT0001…) still comes from the prospect number series.
-- Safe to run more than once.

BEGIN;

ALTER TABLE prospects ADD COLUMN IF NOT EXISTS previous_code varchar(100);

-- One prospect per previous code in a company, ignoring capitals.
CREATE UNIQUE INDEX IF NOT EXISTS uq_prospects_company_previous_code
  ON prospects (company_id, UPPER(previous_code))
  WHERE previous_code IS NOT NULL;

COMMIT;
