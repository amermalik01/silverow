-- scripts/sql/2026-12-17_energy_setup_lists.sql
--
-- Setup › Energy: lists for the energy site form dropdowns
--   gsp      = Grid Supply Point
--   dno      = Distribution Network Operator
--   segments = Segment / Classification
-- Sites keep the chosen name as text (gsp_uk, distributor_network_operator, segment).
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS public.energy_setup_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  list_type text NOT NULL CHECK (list_type IN ('gsp', 'dno', 'segments')),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS energy_setup_lists_company_type_name_uq
  ON public.energy_setup_lists (company_id, list_type, lower(name));

-- Segment / Classification on the site (was not stored until now)
ALTER TABLE public.energy_sites ADD COLUMN IF NOT EXISTS segment text;

-- Start the lists with the values sites already use
INSERT INTO public.energy_setup_lists (company_id, list_type, name)
SELECT DISTINCT s.company_id, 'gsp', TRIM(s.gsp_uk)
  FROM public.energy_sites s
 WHERE NULLIF(TRIM(s.gsp_uk), '') IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.energy_setup_lists (company_id, list_type, name)
SELECT DISTINCT s.company_id, 'dno', TRIM(s.distributor_network_operator)
  FROM public.energy_sites s
 WHERE NULLIF(TRIM(s.distributor_network_operator), '') IS NOT NULL
ON CONFLICT DO NOTHING;

COMMIT;
