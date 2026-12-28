-- db/migrations/014_hr_dashboard_permission.sql
-- HR Dashboard: its own row under HR in Roles & Permissions.
--   hr_dashboard.view   open HR → HR Dashboard
-- Its scope decides whose figures show: the whole company, the person's own department, or
-- only themselves. No role gets it automatically (admins have every permission already);
-- give it to a role in Settings → Roles & Permissions. No tables. Safe to run more than once.

BEGIN;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES ('hr_dashboard', 'HR Dashboard', 'hr', false)
ON CONFLICT (name) DO UPDATE SET display_name = EXCLUDED.display_name, parent_module = 'hr';

INSERT INTO auth_permissions (module, action, code, display_name)
VALUES ('hr_dashboard', 'view', 'hr_dashboard.view', 'HR Dashboard View')
ON CONFLICT (module, action) DO UPDATE SET display_name = EXCLUDED.display_name;

COMMIT;
