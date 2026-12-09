-- scripts/sql/2026-12-09_company_dashboard.sql
-- Company dashboard permission + personal dashboard layouts.
-- (The app also applies this on first use.)

-- 1. Permission: Setup → Roles → "Company Dashboard" → View
INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'company_dashboard', 'Company Dashboard', 'CDB', 1, 4, true
WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = 'company_dashboard');

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT 'company_dashboard', 'view', 'company_dashboard.view', 'View company dashboard'
WHERE NOT EXISTS (SELECT 1 FROM auth_permissions WHERE code = 'company_dashboard.view');
-- If auth_permissions.id has no default, add: id = gen_random_uuid()

-- Optional: give it to every existing role whose name or code contains "manager".
-- INSERT INTO auth_role_permissions (role_id, permission_id, scope)
-- SELECT r.id, p.id, 'company'
-- FROM auth_roles r
-- CROSS JOIN auth_permissions p
-- WHERE p.code = 'company_dashboard.view'
--   AND (r.name ILIKE '%manager%' OR r.code ILIKE '%manager%')
-- ON CONFLICT DO NOTHING;

-- 2. Personal dashboard layout (one row per person per company)
CREATE TABLE IF NOT EXISTS user_dashboard_preferences (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  widgets jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id)
);
