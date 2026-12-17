-- scripts/sql/2026-12-17_energy_site_details.sql
--
-- Energy site "Site Information" additions:
--   latitude / longitude, Lease Site Type, Basis of Occupation (Agreement),
--   Go Live / Install / Commissioning dates, Optimizer (+ history of every change).
-- Lease Site Type and Basis of Occupation are setup lists (Setup > Energy).
-- Safe to run more than once.

BEGIN;

ALTER TABLE public.energy_sites
  ADD COLUMN IF NOT EXISTS site_latitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS site_longitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS lease_site_type text,
  ADD COLUMN IF NOT EXISTS occupation_basis text,
  ADD COLUMN IF NOT EXISTS go_live_date date,
  ADD COLUMN IF NOT EXISTS install_date date,
  ADD COLUMN IF NOT EXISTS commissioning_date date,
  ADD COLUMN IF NOT EXISTS optimizer text;

-- Optimizer history: previous / new value, who and when
CREATE TABLE IF NOT EXISTS public.energy_site_optimizer_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  site_id uuid NOT NULL REFERENCES public.energy_sites (id) ON DELETE CASCADE,
  previous_value text,
  new_value text,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS energy_site_optimizer_history_site_idx
  ON public.energy_site_optimizer_history (company_id, site_id, changed_at DESC);

-- Setup lists now hold five list types (gsp, dno, segments, lease_types, occupation_basis);
-- the API checks the type, so drop the first version's three-value CHECK.
ALTER TABLE IF EXISTS public.energy_setup_lists
  DROP CONSTRAINT IF EXISTS energy_setup_lists_list_type_check;

COMMIT;

-- GSP Code (setup list "gsp_codes" in Setup > Energy)
ALTER TABLE public.energy_sites ADD COLUMN IF NOT EXISTS gsp_code text;
