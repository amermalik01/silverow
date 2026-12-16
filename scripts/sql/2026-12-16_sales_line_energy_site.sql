-- scripts/sql/2026-12-16_sales_line_energy_site.sql
--
-- Sales order lines and credit note (sales return) lines can be linked to an energy site
-- (Energy > Sites) from the Site button in the line's Action column. Safe to run more than once.

BEGIN;

ALTER TABLE public.sales_order_lines ADD COLUMN IF NOT EXISTS energy_site_id uuid;
ALTER TABLE public.credit_note_lines ADD COLUMN IF NOT EXISTS energy_site_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_order_lines_energy_site_id_fkey') THEN
    ALTER TABLE public.sales_order_lines
      ADD CONSTRAINT sales_order_lines_energy_site_id_fkey
      FOREIGN KEY (energy_site_id) REFERENCES public.energy_sites (id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'credit_note_lines_energy_site_id_fkey') THEN
    ALTER TABLE public.credit_note_lines
      ADD CONSTRAINT credit_note_lines_energy_site_id_fkey
      FOREIGN KEY (energy_site_id) REFERENCES public.energy_sites (id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sales_order_lines_energy_site_id_idx
  ON public.sales_order_lines (energy_site_id) WHERE energy_site_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS credit_note_lines_energy_site_id_idx
  ON public.credit_note_lines (energy_site_id) WHERE energy_site_id IS NOT NULL;

COMMIT;
