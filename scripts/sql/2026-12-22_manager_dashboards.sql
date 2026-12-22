-- scripts/sql/2026-12-22_manager_dashboards.sql
--
-- Home page: Sales Manager and Purchase Manager dashboards.
--  - permissions sales_dashboard.view / purchase_dashboard.view (Setup › Roles)
--  - default roles "Sales Manager" and "Purchase Manager" (Procurement Head) in every company
--    (only added where a company doesn't have a role with that code; existing roles are not changed)
-- The app also does this on first use (new companies get the roles when they register).
-- Safe to run more than once.

BEGIN;

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'sales_dashboard', 'Sales Manager Dashboard', 'SDB', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'sales_dashboard');

INSERT INTO public.ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'purchase_dashboard', 'Purchase Manager Dashboard', 'PDB', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM public.ref_modules WHERE name = 'purchase_dashboard');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'sales_dashboard.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('sales_dashboard', 'view', 'sales_dashboard.view', 'View sales manager dashboard');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'sales_dashboard', 'view', 'sales_dashboard.view', 'View sales manager dashboard');
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auth_permissions WHERE code = 'purchase_dashboard.view') THEN
    BEGIN
      INSERT INTO public.auth_permissions (module, action, code, display_name) VALUES ('purchase_dashboard', 'view', 'purchase_dashboard.view', 'View purchase manager dashboard');
    EXCEPTION WHEN not_null_violation THEN
      INSERT INTO public.auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'purchase_dashboard', 'view', 'purchase_dashboard.view', 'View purchase manager dashboard');
    END;
  END IF;
END $$;

-- Default roles for every company that doesn't have them yet
INSERT INTO public.auth_roles (company_id, code, name, description, is_system, status)
SELECT c.id, 'SALES_MANAGER', 'Sales Manager', 'Sales Manager dashboard, customers, quotes, orders and sales documents.', true, true
  FROM public.companies c
 WHERE NOT EXISTS (SELECT 1 FROM public.auth_roles r WHERE r.company_id = c.id AND UPPER(r.code) = 'SALES_MANAGER');

INSERT INTO public.auth_roles (company_id, code, name, description, is_system, status)
SELECT c.id, 'PURCHASE_MANAGER', 'Purchase Manager', 'Procurement Head: Purchase Manager dashboard, suppliers, purchase orders and purchase documents.', true, true
  FROM public.companies c
 WHERE NOT EXISTS (SELECT 1 FROM public.auth_roles r WHERE r.company_id = c.id AND UPPER(r.code) = 'PURCHASE_MANAGER');

-- Their permissions (only roles that have none yet, so admins' changes are kept)
INSERT INTO public.auth_role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.auth_roles r
  JOIN public.auth_permissions p ON p.code = ANY (ARRAY[
    'sales_dashboard.view', 'sales.view', 'customer.view', 'customer.create', 'customer.edit', 'customer.export',
    'crm_lead.view', 'prospect.view', 'sales_quotation.view', 'sales_quotation.create', 'sales_quotation.edit',
    'sales_order.view', 'sales_order.create', 'sales_order.edit', 'sales_invoice.view', 'sales_return.view',
    'posted_sales_return.view', 'product.view', 'rpt_customer_rebate.view'])
 WHERE UPPER(r.code) = 'SALES_MANAGER' AND r.is_system = true
   AND NOT EXISTS (SELECT 1 FROM public.auth_role_permissions x WHERE x.role_id = r.id)
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.auth_role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.auth_roles r
  JOIN public.auth_permissions p ON p.code = ANY (ARRAY[
    'purchase_dashboard.view', 'purchase.view', 'supplier.view', 'supplier.create', 'supplier.edit', 'supplier.export',
    'srm.view', 'purchase_order.view', 'purchase_order.create', 'purchase_order.edit', 'purchase_invoice.view',
    'purchase_return.view', 'posted_purchase_return.view', 'product.view', 'inventory.view', 'rpt_supplier_rebate.view'])
 WHERE UPPER(r.code) = 'PURCHASE_MANAGER' AND r.is_system = true
   AND NOT EXISTS (SELECT 1 FROM public.auth_role_permissions x WHERE x.role_id = r.id)
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
