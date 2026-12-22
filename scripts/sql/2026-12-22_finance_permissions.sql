-- scripts/sql/2026-12-22_finance_permissions.sql
--
-- Role permissions for the Finance section (Setup › Roles › Finance):
--   finance (main area: counts for every finance area), chart_of_accounts,
--   gl_journal, customer_journal, supplier_journal, item_journal, opening_balance
--   actions: view / create / edit / delete / post (chart of accounts has no post)
-- Only adds what is missing; existing modules and permissions are not changed.
-- The app also adds them on first use (lib/services/finance/finance-access.ts). Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'finance', 'Finance', 'FIN', 1, 4, true, NULL
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'finance');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'chart_of_accounts', 'Chart of Accounts', 'COA', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'finance' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'chart_of_accounts');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'gl_journal', 'General Journal', 'GJ', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'finance' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'gl_journal');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'customer_journal', 'Customer Journal', 'CJ', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'finance' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'customer_journal');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'supplier_journal', 'Supplier Journal', 'SJ', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'finance' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'supplier_journal');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'item_journal', 'Item Journal', 'IJ', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'finance' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'item_journal');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
SELECT 'opening_balance', 'Opening Balances', 'OB', 1, 4, true, (SELECT name FROM public.ref_modules WHERE name = 'finance' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'opening_balance');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'finance.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('finance', 'view', 'finance.view', 'View in every finance area');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'finance', 'view', 'finance.view', 'View in every finance area');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'finance.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('finance', 'create', 'finance.create', 'Add in every finance area');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'finance', 'create', 'finance.create', 'Add in every finance area');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'finance.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('finance', 'edit', 'finance.edit', 'Edit in every finance area');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'finance', 'edit', 'finance.edit', 'Edit in every finance area');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'finance.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('finance', 'delete', 'finance.delete', 'Delete in every finance area');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'finance', 'delete', 'finance.delete', 'Delete in every finance area');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'finance.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('finance', 'post', 'finance.post', 'Post in every finance area');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'finance', 'post', 'finance.post', 'Post in every finance area');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'chart_of_accounts.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('chart_of_accounts', 'view', 'chart_of_accounts.view', 'View chart of accounts');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'chart_of_accounts', 'view', 'chart_of_accounts.view', 'View chart of accounts');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'chart_of_accounts.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('chart_of_accounts', 'create', 'chart_of_accounts.create', 'Add chart of accounts');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'chart_of_accounts', 'create', 'chart_of_accounts.create', 'Add chart of accounts');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'chart_of_accounts.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('chart_of_accounts', 'edit', 'chart_of_accounts.edit', 'Edit chart of accounts');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'chart_of_accounts', 'edit', 'chart_of_accounts.edit', 'Edit chart of accounts');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'chart_of_accounts.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('chart_of_accounts', 'delete', 'chart_of_accounts.delete', 'Delete chart of accounts');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'chart_of_accounts', 'delete', 'chart_of_accounts.delete', 'Delete chart of accounts');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'gl_journal.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('gl_journal', 'view', 'gl_journal.view', 'View general journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'gl_journal', 'view', 'gl_journal.view', 'View general journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'gl_journal.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('gl_journal', 'create', 'gl_journal.create', 'Add general journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'gl_journal', 'create', 'gl_journal.create', 'Add general journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'gl_journal.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('gl_journal', 'edit', 'gl_journal.edit', 'Edit general journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'gl_journal', 'edit', 'gl_journal.edit', 'Edit general journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'gl_journal.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('gl_journal', 'delete', 'gl_journal.delete', 'Delete general journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'gl_journal', 'delete', 'gl_journal.delete', 'Delete general journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'gl_journal.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('gl_journal', 'post', 'gl_journal.post', 'Post general journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'gl_journal', 'post', 'gl_journal.post', 'Post general journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer_journal.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer_journal', 'view', 'customer_journal.view', 'View customer journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer_journal', 'view', 'customer_journal.view', 'View customer journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer_journal.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer_journal', 'create', 'customer_journal.create', 'Add customer journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer_journal', 'create', 'customer_journal.create', 'Add customer journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer_journal.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer_journal', 'edit', 'customer_journal.edit', 'Edit customer journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer_journal', 'edit', 'customer_journal.edit', 'Edit customer journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer_journal.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer_journal', 'delete', 'customer_journal.delete', 'Delete customer journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer_journal', 'delete', 'customer_journal.delete', 'Delete customer journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'customer_journal.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('customer_journal', 'post', 'customer_journal.post', 'Post customer journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'customer_journal', 'post', 'customer_journal.post', 'Post customer journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier_journal.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier_journal', 'view', 'supplier_journal.view', 'View supplier journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier_journal', 'view', 'supplier_journal.view', 'View supplier journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier_journal.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier_journal', 'create', 'supplier_journal.create', 'Add supplier journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier_journal', 'create', 'supplier_journal.create', 'Add supplier journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier_journal.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier_journal', 'edit', 'supplier_journal.edit', 'Edit supplier journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier_journal', 'edit', 'supplier_journal.edit', 'Edit supplier journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier_journal.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier_journal', 'delete', 'supplier_journal.delete', 'Delete supplier journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier_journal', 'delete', 'supplier_journal.delete', 'Delete supplier journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'supplier_journal.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('supplier_journal', 'post', 'supplier_journal.post', 'Post supplier journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'supplier_journal', 'post', 'supplier_journal.post', 'Post supplier journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'item_journal.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('item_journal', 'view', 'item_journal.view', 'View item journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'item_journal', 'view', 'item_journal.view', 'View item journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'item_journal.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('item_journal', 'create', 'item_journal.create', 'Add item journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'item_journal', 'create', 'item_journal.create', 'Add item journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'item_journal.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('item_journal', 'edit', 'item_journal.edit', 'Edit item journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'item_journal', 'edit', 'item_journal.edit', 'Edit item journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'item_journal.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('item_journal', 'delete', 'item_journal.delete', 'Delete item journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'item_journal', 'delete', 'item_journal.delete', 'Delete item journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'item_journal.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('item_journal', 'post', 'item_journal.post', 'Post item journal');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'item_journal', 'post', 'item_journal.post', 'Post item journal');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'opening_balance.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('opening_balance', 'view', 'opening_balance.view', 'View opening balances');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'opening_balance', 'view', 'opening_balance.view', 'View opening balances');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'opening_balance.create') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('opening_balance', 'create', 'opening_balance.create', 'Add opening balances');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'opening_balance', 'create', 'opening_balance.create', 'Add opening balances');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'opening_balance.edit') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('opening_balance', 'edit', 'opening_balance.edit', 'Edit opening balances');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'opening_balance', 'edit', 'opening_balance.edit', 'Edit opening balances');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'opening_balance.delete') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('opening_balance', 'delete', 'opening_balance.delete', 'Delete opening balances');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'opening_balance', 'delete', 'opening_balance.delete', 'Delete opening balances');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'opening_balance.post') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('opening_balance', 'post', 'opening_balance.post', 'Post opening balances');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'opening_balance', 'post', 'opening_balance.post', 'Post opening balances');
    END;
  END IF;
END $$;

COMMIT;
