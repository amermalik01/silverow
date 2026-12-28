-- db/migrations/002_rbac_crm_permissions.sql

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT p.module, p.action::auth_permission_action_enum, p.module || '.' || p.action,
       m.display_name || ' ' || initcap(p.action)
FROM (VALUES
  ('crm', 'convert'),
  ('prospect', 'view'), ('prospect', 'create'), ('prospect', 'edit'), ('prospect', 'delete'),
  ('prospect', 'convert'),
  ('prospect_offer', 'view'), ('prospect_offer', 'create'), ('prospect_offer', 'edit'),
  ('prospect_offer', 'delete'), ('prospect_offer', 'convert')
) AS p(module, action)
JOIN ref_modules m ON m.name = p.module
ON CONFLICT (module, action) DO NOTHING;
