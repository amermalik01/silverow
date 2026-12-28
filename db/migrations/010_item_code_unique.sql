-- db/migrations/010_item_code_unique.sql
-- Each item code is used once per company, ignoring capitals and spaces at either end.
-- The item form and the Data Migration import both rely on it: an item code always means one item.
-- Deleted items don't count, so their codes can be used again. Empty codes aren't checked.
-- Before applying, check no company has two live items with the same code (the index can't be built otherwise).
-- Safe to run more than once.

BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_items_company_item_code
  ON items (company_id, UPPER(TRIM(item_code)))
  WHERE item_code IS NOT NULL AND TRIM(item_code) <> '' AND deleted_at IS NULL;

COMMIT;
