-- scripts/sql/2026-12-24_item_tracking_and_gl_entry_no.sql
--
-- 1. Item tracking type (NONE / BATCH / SERIAL / BATCH_SERIAL)
-- 2. GL entry numbers: draft item journal lines no longer take a number on every save;
--    they are numbered when the journal is posted.
--
-- Run this BEFORE deploying the matching code (the code reads items.tracking_type and calls
-- assign_journal_line_entry_nos()). Safe to run more than once.

-- ===================================================================================== --
-- 1. Item tracking type
-- ===================================================================================== --

ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS tracking_type text NOT NULL DEFAULT 'NONE';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'items_tracking_type_check') THEN
    ALTER TABLE public.items
      ADD CONSTRAINT items_tracking_type_check
      CHECK (tracking_type IN ('NONE', 'BATCH', 'SERIAL', 'BATCH_SERIAL'));
  END IF;
END $$;

COMMENT ON COLUMN public.items.tracking_type IS
  'NONE: no tracking. BATCH: every receipt needs a batch no. SERIAL: every unit needs its own serial no (quantity 1 each). BATCH_SERIAL: both.';

-- Rules kept by the database, whichever screen or import writes the item:
--   * a service item is never tracked;
--   * the tracking type can't change while the item has stock on hand: that stock was
--     received under the old rule (e.g. without serial numbers).
CREATE OR REPLACE FUNCTION public.items_tracking_type_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $BODY$
DECLARE
  on_hand numeric;
BEGIN
  NEW.tracking_type := UPPER(COALESCE(NULLIF(BTRIM(NEW.tracking_type), ''), 'NONE'));

  IF COALESCE(NEW.item_type, 1) = 2 THEN
    NEW.tracking_type := 'NONE';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.tracking_type IS DISTINCT FROM OLD.tracking_type THEN
    SELECT COALESCE(SUM(ile.remaining_quantity), 0)
      INTO on_hand
      FROM public.inventory_ledger_entries ile
     WHERE ile.company_id = NEW.company_id
       AND ile.item_id = NEW.id
       AND ile.direction = 'IN'
       AND ile.remaining_quantity > 0;

    IF on_hand > 0 THEN
      RAISE EXCEPTION 'The tracking type of item % can''t be changed while % is in stock.', NEW.item_code, on_hand
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$BODY$;

DROP TRIGGER IF EXISTS trg_items_tracking_type_guard ON public.items;
CREATE TRIGGER trg_items_tracking_type_guard
  BEFORE INSERT OR UPDATE OF tracking_type, item_type ON public.items
  FOR EACH ROW EXECUTE FUNCTION public.items_tracking_type_guard();

-- Serial look-ups ("is this serial already in stock?") on receipts and journals
CREATE INDEX IF NOT EXISTS ix_ile_open_serial
  ON public.inventory_ledger_entries (company_id, item_id, (UPPER(BTRIM(serial_no))))
  WHERE direction = 'IN' AND remaining_quantity > 0 AND serial_no IS NOT NULL;

-- ===================================================================================== --
-- 2. GL entry numbers
-- ===================================================================================== --

-- Draft item journal lines are saved without a number (posting numbers them)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'journal_entry_lines'
       AND column_name = 'entry_no' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.journal_entry_lines ALTER COLUMN entry_no DROP NOT NULL;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assign_gl_entry_no()
    RETURNS trigger
    LANGUAGE 'plpgsql'
    COST 100
    VOLATILE NOT LEAKPROOF
AS $BODY$
DECLARE
    next_no BIGINT;
BEGIN
    IF NEW.entry_no IS NULL THEN
        -- A line of an unposted item journal is a draft: it takes its number when the
        -- journal is posted (assign_journal_line_entry_nos). Numbering every draft save
        -- burned numbers and left gaps in the GL entry sequence.
        IF TG_TABLE_NAME = 'journal_entry_lines' AND EXISTS (
            SELECT 1
              FROM public.journal_entries je
             WHERE je.id = NEW.journal_id
               AND je.company_id = NEW.company_id
               AND je.source = 'ITEM_JOURNAL'
               AND COALESCE(je.is_posted, false) = false
        ) THEN
            RETURN NEW;
        END IF;

        -- Upsert counter for company and retrieve next value atomically
        INSERT INTO public.company_gl_entry_counters (company_id, last_entry_no)
        VALUES (NEW.company_id, 1)
        ON CONFLICT (company_id)
        DO UPDATE SET
            last_entry_no = company_gl_entry_counters.last_entry_no + 1,
            updated_at = now()
        RETURNING last_entry_no INTO next_no;

        NEW.entry_no := next_no;
    END IF;
    RETURN NEW;
END;
$BODY$;

ALTER FUNCTION public.assign_gl_entry_no()
    OWNER TO prisma_migration;

-- Numbers the journal's lines that have none, in line order, from the company's counter
-- (one counter update for the whole journal). Called when an item journal is posted.
CREATE OR REPLACE FUNCTION public.assign_journal_line_entry_nos(p_company_id uuid, p_journal_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $BODY$
DECLARE
  n integer;
  last_no bigint;
BEGIN
  SELECT COUNT(*) INTO n
    FROM public.journal_entry_lines
   WHERE company_id = p_company_id AND journal_id = p_journal_id AND entry_no IS NULL;

  IF n = 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.company_gl_entry_counters (company_id, last_entry_no)
  VALUES (p_company_id, n)
  ON CONFLICT (company_id)
  DO UPDATE SET
      last_entry_no = company_gl_entry_counters.last_entry_no + n,
      updated_at = now()
  RETURNING last_entry_no INTO last_no;

  UPDATE public.journal_entry_lines l
     SET entry_no = last_no - n + o.rn
    FROM (
      SELECT id, ROW_NUMBER() OVER (ORDER BY line_no, created_at, id) AS rn
        FROM public.journal_entry_lines
       WHERE company_id = p_company_id AND journal_id = p_journal_id AND entry_no IS NULL
    ) o
   WHERE l.id = o.id;

  RETURN n;
END;
$BODY$;

ALTER FUNCTION public.assign_journal_line_entry_nos(uuid, uuid)
    OWNER TO prisma_migration;

-- Check: the trigger is still attached (it calls the function replaced above)
-- SELECT tgname, tgrelid::regclass FROM pg_trigger WHERE tgfoid = 'public.assign_gl_entry_no'::regproc;
