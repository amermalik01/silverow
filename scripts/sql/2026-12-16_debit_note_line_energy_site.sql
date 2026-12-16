-- scripts/sql/2026-12-16_debit_note_line_energy_site.sql
--
-- Debit note lines can be linked to an energy site (Energy > Sites)
-- from the Site button in the line's Action column. Safe to run more than once.

BEGIN;

ALTER TABLE public.debit_note_lines
  ADD COLUMN IF NOT EXISTS energy_site_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'debit_note_lines_energy_site_id_fkey'
  ) THEN
    ALTER TABLE public.debit_note_lines
      ADD CONSTRAINT debit_note_lines_energy_site_id_fkey
      FOREIGN KEY (energy_site_id) REFERENCES public.energy_sites (id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS debit_note_lines_energy_site_id_idx
  ON public.debit_note_lines (energy_site_id)
  WHERE energy_site_id IS NOT NULL;

COMMIT;
