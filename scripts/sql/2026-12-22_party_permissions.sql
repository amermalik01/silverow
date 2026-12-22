-- scripts/sql/2026-12-22_party_permissions.sql
--
-- Role permissions for the party areas (Setup › Roles):
--   crm_lead.*  CRM Leads    customer.*  Customers    srm.*  SRM Vendors    supplier.*  Suppliers
--   actions: view, create, edit, delete, export (+ convert for CRM Leads and SRM Vendors)
-- Only adds what is missing; existing modules and permissions are not changed.
-- The app also adds them on first use (lib/services/parties/party-access.ts).
-- Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'crm_lead', 'CRM Leads', 'CRM', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'sales' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'crm_lead');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'crm_lead.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('crm_lead', 'view', 'crm_lead.view', 'View crm leads');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'crm_lead', 'view', 'crm_lead.view', 'View crm leads');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'crm_lead.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('crm_lead', 'create', 'crm_lead.create', 'Add crm leads');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'crm_lead', 'create', 'crm_lead.create', 'Add crm leads');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'crm_lead.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('crm_lead', 'edit', 'crm_lead.edit', 'Edit crm leads');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'crm_lead', 'edit', 'crm_lead.edit', 'Edit crm leads');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'crm_lead.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('crm_lead', 'delete', 'crm_lead.delete', 'Delete crm leads');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'crm_lead', 'delete', 'crm_lead.delete', 'Delete crm leads');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'crm_lead.convert') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('crm_lead', 'convert', 'crm_lead.convert', 'Convert crm leads');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'crm_lead', 'convert', 'crm_lead.convert', 'Convert crm leads');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'crm_lead.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('crm_lead', 'export', 'crm_lead.export', 'Export crm leads');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'crm_lead', 'export', 'crm_lead.export', 'Export crm leads');
    END;
  END IF;
END $$;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'customer', 'Customers', 'CU', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'sales' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'customer');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer', 'view', 'customer.view', 'View customers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer', 'view', 'customer.view', 'View customers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer', 'create', 'customer.create', 'Add customers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer', 'create', 'customer.create', 'Add customers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer', 'edit', 'customer.edit', 'Edit customers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer', 'edit', 'customer.edit', 'Edit customers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer', 'delete', 'customer.delete', 'Delete customers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer', 'delete', 'customer.delete', 'Delete customers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer', 'export', 'customer.export', 'Export customers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer', 'export', 'customer.export', 'Export customers');
    END;
  END IF;
END $$;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'srm', 'SRM Vendors', 'SRM', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'purchase' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'srm');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'srm.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('srm', 'view', 'srm.view', 'View srm vendors');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'srm', 'view', 'srm.view', 'View srm vendors');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'srm.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('srm', 'create', 'srm.create', 'Add srm vendors');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'srm', 'create', 'srm.create', 'Add srm vendors');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'srm.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('srm', 'edit', 'srm.edit', 'Edit srm vendors');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'srm', 'edit', 'srm.edit', 'Edit srm vendors');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'srm.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('srm', 'delete', 'srm.delete', 'Delete srm vendors');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'srm', 'delete', 'srm.delete', 'Delete srm vendors');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'srm.convert') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('srm', 'convert', 'srm.convert', 'Convert srm vendors');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'srm', 'convert', 'srm.convert', 'Convert srm vendors');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'srm.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('srm', 'export', 'srm.export', 'Export srm vendors');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'srm', 'export', 'srm.export', 'Export srm vendors');
    END;
  END IF;
END $$;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'supplier', 'Suppliers', 'SU', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'purchase' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'supplier');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier', 'view', 'supplier.view', 'View suppliers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier', 'view', 'supplier.view', 'View suppliers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier', 'create', 'supplier.create', 'Add suppliers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier', 'create', 'supplier.create', 'Add suppliers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier', 'edit', 'supplier.edit', 'Edit suppliers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier', 'edit', 'supplier.edit', 'Edit suppliers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier', 'delete', 'supplier.delete', 'Delete suppliers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier', 'delete', 'supplier.delete', 'Delete suppliers');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier.export') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier', 'export', 'supplier.export', 'Export suppliers');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier', 'export', 'supplier.export', 'Export suppliers');
    END;
  END IF;
END $$;

COMMIT;
