-- db/migrations/008_data_migration_permissions.sql
-- Data Migration: its own tab in Roles & Permissions.
--   data_migration.view            open Settings → Data Migration
--   dm_<group>.view                see that group's imports
--   dm_<group>.create  ("Import")  import files into it (and get its Excel template)
-- No tables yet; this only adds the permissions. Admins have them already.
-- Safe to run more than once.

BEGIN;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES ('data_migration', 'Data Migration', NULL, false)
ON CONFLICT (name) DO NOTHING;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES
  ('dm_crm',             'Prospects (CRM)',  'data_migration', false),
  ('dm_customer',        'Customers',        'data_migration', false),
  ('dm_stores',          'Stores',           'data_migration', false),
  ('dm_srm',             'Supplier Prospects (SRM)', 'data_migration', false),
  ('dm_supplier',        'Suppliers',        'data_migration', false),
  ('dm_warehouses',      'Warehouses',       'data_migration', false),
  ('dm_inventory_setup', 'Inventory Setup',  'data_migration', false),
  ('dm_items',           'Items',            'data_migration', false),
  ('dm_opening_balance', 'Opening Balances', 'data_migration', false)
ON CONFLICT (name) DO UPDATE SET display_name = EXCLUDED.display_name;

INSERT INTO auth_permissions (module, action, code, display_name)
VALUES ('data_migration', 'view', 'data_migration.view', 'Data Migration View')
ON CONFLICT (module, action) DO NOTHING;

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT m.name, a.action, m.name || '.' || a.action,
       'Data Migration ' || m.display_name || ' ' ||
       CASE a.action WHEN 'create' THEN 'Import' ELSE 'View' END
FROM ref_modules m
CROSS JOIN (VALUES ('view'::auth_permission_action_enum),
                   ('create'::auth_permission_action_enum)) AS a(action)
WHERE m.parent_module = 'data_migration'
ON CONFLICT (module, action) DO UPDATE SET display_name = EXCLUDED.display_name;

COMMIT;
