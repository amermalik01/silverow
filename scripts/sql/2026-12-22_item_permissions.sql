-- scripts/sql/2026-12-22_item_permissions.sql
--
-- Role permissions for Items (Setup › Roles, permission module "product"):
--   product.view / .create / .edit / .delete / .export
-- Only adds what is missing. The app also adds them on first use
-- (lib/services/inventory/item-access.ts). Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'product', 'Items', 'IT', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'inventory' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'product');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'product.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('product', 'view', 'product.view', 'View items');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'product', 'view', 'product.view', 'View items');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'product.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('product', 'create', 'product.create', 'Add items');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'product', 'create', 'product.create', 'Add items');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'product.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('product', 'edit', 'product.edit', 'Edit items, prices and units of measure');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'product', 'edit', 'product.edit', 'Edit items, prices and units of measure');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'product.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('product', 'delete', 'product.delete', 'Delete items');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'product', 'delete', 'product.delete', 'Delete items');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'product.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('product', 'export', 'product.export', 'Export the item list');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'product', 'export', 'product.export', 'Export the item list');
    END;
  END IF;
END $$;

COMMIT;
