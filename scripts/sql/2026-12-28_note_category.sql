-- scripts/sql/2026-12-28_note_category.sql
--
-- Notes keep their category (the Notes tab of every module sends one; it wasn't stored).
-- Employees use their own list: General, Performance, Absence, Training, Disciplinary, Personal.
-- Safe to run more than once.

ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS category text;

CREATE INDEX IF NOT EXISTS ix_notes_record ON public.notes (company_id, module, record_id, created_at DESC);
