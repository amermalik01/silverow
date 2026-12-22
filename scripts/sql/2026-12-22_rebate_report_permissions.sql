-- scripts/sql/2026-12-22_rebate_report_permissions.sql
--
-- Reports › Customer Rebate / Supplier Rebate: role permissions (Setup › Roles)
--   rpt_customer_rebate.view / .export, rpt_supplier_rebate.view / .export
-- The app also adds them on first use. Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'rpt_customer_rebate', 'Customer Rebate Report', 'RCR', 1, 4, true, (SELECT parent_module FROM public.ref_modules WHERE name LIKE 'rpt\_%' AND parent_module IS NOT NULL LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'rpt_customer_rebate');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'rpt_customer_rebate.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('rpt_customer_rebate', 'view', 'rpt_customer_rebate.view', 'View customer rebate report');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'rpt_customer_rebate', 'view', 'rpt_customer_rebate.view', 'View customer rebate report');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'rpt_customer_rebate.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('rpt_customer_rebate', 'export', 'rpt_customer_rebate.export', 'Export customer rebate report');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'rpt_customer_rebate', 'export', 'rpt_customer_rebate.export', 'Export customer rebate report');
    END;
  END IF;
END $$;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'rpt_supplier_rebate', 'Supplier Rebate Report', 'RSR', 1, 4, true, (SELECT parent_module FROM public.ref_modules WHERE name LIKE 'rpt\_%' AND parent_module IS NOT NULL LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'rpt_supplier_rebate');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'rpt_supplier_rebate.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('rpt_supplier_rebate', 'view', 'rpt_supplier_rebate.view', 'View supplier rebate report');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'rpt_supplier_rebate', 'view', 'rpt_supplier_rebate.view', 'View supplier rebate report');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'rpt_supplier_rebate.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('rpt_supplier_rebate', 'export', 'rpt_supplier_rebate.export', 'Export supplier rebate report');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'rpt_supplier_rebate', 'export', 'rpt_supplier_rebate.export', 'Export supplier rebate report');
    END;
  END IF;
END $$;

COMMIT;
