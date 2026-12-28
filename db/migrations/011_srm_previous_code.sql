-- db/migrations/011_srm_previous_code.sql
-- Supplier prospects (SRM vendors) keep the code they had in the system they came from
-- ("Previous Code"), like CRM prospects (009), so a Data Migration import can match their
-- contacts, locations and notes to them, and importing the same file again updates them
-- instead of adding them twice. Their own number (SRM0001…) still comes from the SRM number series.
-- Safe to run more than once.

BEGIN;

ALTER TABLE parties ADD COLUMN IF NOT EXISTS previous_code varchar(100);

-- One supplier prospect per previous code in a company, ignoring capitals.
CREATE UNIQUE INDEX IF NOT EXISTS uq_parties_srm_previous_code
  ON parties (company_id, UPPER(previous_code))
  WHERE previous_code IS NOT NULL AND is_srm_vendor;

COMMIT;
