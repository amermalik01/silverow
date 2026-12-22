-- scripts/sql/2026-12-22_fixed_asset_permissions.sql
--
-- Role permissions for the Fixed Assets module (Setup › Roles › Fixed Assets):
--   fixed_asset.view / .create / .edit / .delete / .post
-- Company admins always have them; give other roles what they need.
-- The app also adds them on first use (lib/services/fixed-assets/fa-permissions.ts).
-- Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'fixed_asset', 'Fixed Assets', 'FA-', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'fixed_asset');

UPDATE public.ref_modules SET display_name = 'Fixed Assets' WHERE name = 'fixed_asset' AND display_name = 'Fixed Asset';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'fixed_asset.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('fixed_asset', 'view', 'fixed_asset.view', 'View fixed assets');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'fixed_asset', 'view', 'fixed_asset.view', 'View fixed assets');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'fixed_asset.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('fixed_asset', 'create', 'fixed_asset.create', 'Add fixed assets, transfers, disposals and depreciation runs');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'fixed_asset', 'create', 'fixed_asset.create', 'Add fixed assets, transfers, disposals and depreciation runs');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'fixed_asset.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('fixed_asset', 'edit', 'fixed_asset.edit', 'Edit fixed assets and disposal drafts');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'fixed_asset', 'edit', 'fixed_asset.edit', 'Edit fixed assets and disposal drafts');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'fixed_asset.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('fixed_asset', 'delete', 'fixed_asset.delete', 'Delete fixed assets and drafts, cancel transfers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'fixed_asset', 'delete', 'fixed_asset.delete', 'Delete fixed assets and drafts, cancel transfers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'fixed_asset.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name)
      VALUES ('fixed_asset', 'post', 'fixed_asset.post', 'Post depreciation and disposals to the G/L');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name)
      VALUES (gen_random_uuid(), 'fixed_asset', 'post', 'fixed_asset.post', 'Post depreciation and disposals to the G/L');
    END;
  END IF;
END $$;

COMMIT;
