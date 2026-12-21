-- scripts/sql/2026-12-21_fixed_asset_reports_permission.sql
--
-- "Fixed Asset Reports" permissions for Setup › Roles (rpt_fixed_assets.view / .export).
-- The app also adds them on first use (lib/services/fixed-assets/fa-report.service.ts).
-- Company admins always have access; give other roles the View permission to run the reports.
-- Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'rpt_fixed_assets', 'Fixed Asset Reports', 'RFA', 1, 4, true,
       (SELECT parent_module FROM public.ref_modules WHERE name LIKE 'rpt\_%' AND parent_module IS NOT NULL LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'rpt_fixed_assets');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'rpt_fixed_assets.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('rpt_fixed_assets', 'view', 'rpt_fixed_assets.view', 'View fixed asset reports');
    EXCEPTION WHEN not_null_violation THEN
      -- auth_permissions.id has no default on some databases
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'rpt_fixed_assets', 'view', 'rpt_fixed_assets.view', 'View fixed asset reports');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'rpt_fixed_assets.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('rpt_fixed_assets', 'export', 'rpt_fixed_assets.export', 'Export fixed asset reports');
    EXCEPTION WHEN not_null_violation THEN
      -- auth_permissions.id has no default on some databases
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'rpt_fixed_assets', 'export', 'rpt_fixed_assets.export', 'Export fixed asset reports');
    END;
  END IF;
END $$;

COMMIT;
