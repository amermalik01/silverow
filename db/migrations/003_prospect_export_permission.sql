-- db/migrations/003_prospect_export_permission.sql

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT 'prospect', 'export'::auth_permission_action_enum, 'prospect.export',
       m.display_name || ' Export'
FROM ref_modules m
WHERE m.name = 'prospect'
ON CONFLICT (module, action) DO NOTHING;
