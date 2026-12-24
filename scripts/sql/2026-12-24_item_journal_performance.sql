-- scripts/sql/2026-12-24_item_journal_performance.sql
--
-- Item journal performance. Run Part 1, check the app, then Part 2.
-- Part 1 only adds indexes (CONCURRENTLY: no table locks, so run it outside a transaction,
-- one statement at a time if your tool wraps scripts in BEGIN/COMMIT).

-- ===================================================================================== --
-- Part 1: indexes that match the queries
-- ===================================================================================== --

-- Item journal list: WHERE company_id AND source [AND is_posted] ORDER BY entry_no
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_journal_entries_list
  ON public.journal_entries (company_id, source, is_posted, entry_no DESC);

-- ... sorted by date
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_journal_entries_source_date
  ON public.journal_entries (company_id, source, entry_date DESC);

-- Lines of a journal in order (load, save, post)
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_jel_journal_line_no
  ON public.journal_entry_lines (journal_id, line_no);

-- Account reporting per company and date
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_jel_company_account_date
  ON public.journal_entry_lines (company_id, account_id, posting_date);

-- Item history
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_jel_company_item
  ON public.journal_entry_lines (company_id, item_id)
  WHERE item_id IS NOT NULL;

-- Party sub-ledger look-ups
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_jel_company_party
  ON public.journal_entry_lines (company_id, party_type, party_id)
  WHERE party_id IS NOT NULL;

-- Allocations of journal lines (load, save, post)
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_ia_company_journal_line
  ON public.inventory_allocations (company_id, journal_line_id)
  WHERE journal_line_id IS NOT NULL;

ANALYZE public.journal_entries;
ANALYZE public.journal_entry_lines;

-- ===================================================================================== --
-- Part 2: unique entry numbers, and remove indexes the ones above replace
-- ===================================================================================== --

-- 2a. Entry numbers unique per company and source. Duplicates are listed first; the
--     unique index is created only when there are none.
DO $$
DECLARE
  dup record;
  n int := 0;
BEGIN
  FOR dup IN
    SELECT company_id, source, entry_no, COUNT(*) AS c
      FROM public.journal_entries
     GROUP BY company_id, source, entry_no
    HAVING COUNT(*) > 1
     ORDER BY c DESC
     LIMIT 50
  LOOP
    n := n + 1;
    RAISE WARNING 'Duplicate entry_no % (source %, company %): % journals', dup.entry_no, dup.source, dup.company_id, dup.c;
  END LOOP;

  IF n = 0 THEN
    EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ux_journal_entries_company_source_entry_no
               ON public.journal_entries (company_id, source, entry_no)';
    RAISE NOTICE 'Unique index on (company_id, source, entry_no) created.';
  ELSE
    RAISE WARNING 'Unique index NOT created: renumber the duplicates above, then run this block again.';
  END IF;
END $$;

-- 2b. Redundant indexes (covered by the composite indexes of Part 1)
DROP INDEX IF EXISTS public.idx_journal_company;          -- every other index starts with company_id
DROP INDEX IF EXISTS public.idx_journal_company_posted;   -- low selectivity; ix_journal_entries_list
DROP INDEX IF EXISTS public.idx_journal_company_source;   -- ix_journal_entries_list / _source_date
DROP INDEX IF EXISTS public.idx_journal_lines_journal;    -- ix_jel_journal_line_no
DROP INDEX IF EXISTS public.idx_journal_lines_company;    -- the composites start with company_id
DROP INDEX IF EXISTS public.idx_journal_lines_item;       -- ix_jel_company_item
DROP INDEX IF EXISTS public.idx_journal_lines_party;      -- ix_jel_company_party
-- Kept: idx_journal_company_date, idx_journal_company_type, idx_journal_entry_no and
-- idx_journal_lines_account (other modules look journals up by type / number, and
-- lines by account without a company filter).

-- ===================================================================================== --
-- Part 3 (optional): timestamps with time zone
-- ===================================================================================== --
-- created_at / updated_at / posted_at are "timestamp without time zone". For companies in
-- different time zones timestamptz is safer. The values are read as the database server's
-- time zone. This rewrites both tables (locks them while it runs): do it in a quiet window.
--
-- ALTER TABLE public.journal_entries
--   ALTER COLUMN created_at TYPE timestamptz USING created_at AT TIME ZONE current_setting('TimeZone'),
--   ALTER COLUMN updated_at TYPE timestamptz USING updated_at AT TIME ZONE current_setting('TimeZone'),
--   ALTER COLUMN posted_at  TYPE timestamptz USING posted_at  AT TIME ZONE current_setting('TimeZone');
-- ALTER TABLE public.journal_entry_lines
--   ALTER COLUMN created_at TYPE timestamptz USING created_at AT TIME ZONE current_setting('TimeZone');
