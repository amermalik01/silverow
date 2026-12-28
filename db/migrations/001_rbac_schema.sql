-- db/migrations/001_rbac_schema.sql

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'auth_permission_action_enum') THEN
    CREATE TYPE auth_permission_action_enum AS ENUM
      ('view', 'create', 'edit', 'delete', 'approve', 'convert', 'dispatch', 'receive', 'post', 'export');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'auth_permission_scope_enum') THEN
    CREATE TYPE auth_permission_scope_enum AS ENUM ('own', 'department', 'company');
  END IF;
END $$;

ALTER TABLE auth_permissions
  ALTER COLUMN action TYPE auth_permission_action_enum
  USING action::auth_permission_action_enum;

CREATE UNIQUE INDEX IF NOT EXISTS auth_permissions_code_key ON auth_permissions (code);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auth_permissions_module_fkey') THEN
    ALTER TABLE auth_permissions ADD CONSTRAINT auth_permissions_module_fkey
      FOREIGN KEY (module) REFERENCES ref_modules (name) ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auth_roles_company_id_fkey') THEN
    ALTER TABLE auth_roles ADD CONSTRAINT auth_roles_company_id_fkey
      FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS auth_roles_id_company_id_key ON auth_roles (id, company_id);

ALTER TABLE auth_role_permissions
  ADD COLUMN IF NOT EXISTS scope auth_permission_scope_enum NOT NULL DEFAULT 'company';

CREATE INDEX IF NOT EXISTS idx_auth_role_permissions_permission_id ON auth_role_permissions (permission_id);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS perm_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS users_id_company_id_key ON users (id, company_id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_roles_company_id_fkey') THEN
    ALTER TABLE user_roles ADD CONSTRAINT user_roles_company_id_fkey
      FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_roles_role_id_company_id_fkey') THEN
    ALTER TABLE user_roles ADD CONSTRAINT user_roles_role_id_company_id_fkey
      FOREIGN KEY (role_id, company_id) REFERENCES auth_roles (id, company_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_roles_user_id_company_id_fkey') THEN
    ALTER TABLE user_roles ADD CONSTRAINT user_roles_user_id_company_id_fkey
      FOREIGN KEY (user_id, company_id) REFERENCES users (id, company_id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON user_roles (role_id);

CREATE OR REPLACE FUNCTION rbac_bump_on_role_permissions() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE users SET perm_version = perm_version + 1
    WHERE id IN (SELECT ur.user_id FROM user_roles ur
                 WHERE ur.role_id IN (SELECT role_id FROM new_rows));
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE users SET perm_version = perm_version + 1
    WHERE id IN (SELECT ur.user_id FROM user_roles ur
                 WHERE ur.role_id IN (SELECT role_id FROM old_rows));
  ELSE
    UPDATE users SET perm_version = perm_version + 1
    WHERE id IN (SELECT ur.user_id FROM user_roles ur
                 WHERE ur.role_id IN (SELECT role_id FROM new_rows
                                      UNION SELECT role_id FROM old_rows));
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION rbac_bump_on_user_roles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE users SET perm_version = perm_version + 1
    WHERE id IN (SELECT user_id FROM new_rows);
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE users SET perm_version = perm_version + 1
    WHERE id IN (SELECT user_id FROM old_rows);
  ELSE
    UPDATE users SET perm_version = perm_version + 1
    WHERE id IN (SELECT user_id FROM new_rows UNION SELECT user_id FROM old_rows);
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION rbac_bump_on_role_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE users SET perm_version = perm_version + 1
  WHERE id IN (SELECT ur.user_id
               FROM user_roles ur
               JOIN new_rows n ON n.id = ur.role_id
               JOIN old_rows o ON o.id = n.id
               WHERE n.status IS DISTINCT FROM o.status);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_auth_role_permissions_ins ON auth_role_permissions;
DROP TRIGGER IF EXISTS trg_auth_role_permissions_del ON auth_role_permissions;
DROP TRIGGER IF EXISTS trg_auth_role_permissions_upd ON auth_role_permissions;
CREATE TRIGGER trg_auth_role_permissions_ins AFTER INSERT ON auth_role_permissions
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_role_permissions();
CREATE TRIGGER trg_auth_role_permissions_del AFTER DELETE ON auth_role_permissions
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_role_permissions();
CREATE TRIGGER trg_auth_role_permissions_upd AFTER UPDATE ON auth_role_permissions
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_role_permissions();

DROP TRIGGER IF EXISTS trg_user_roles_ins ON user_roles;
DROP TRIGGER IF EXISTS trg_user_roles_del ON user_roles;
DROP TRIGGER IF EXISTS trg_user_roles_upd ON user_roles;
CREATE TRIGGER trg_user_roles_ins AFTER INSERT ON user_roles
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_user_roles();
CREATE TRIGGER trg_user_roles_del AFTER DELETE ON user_roles
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_user_roles();
CREATE TRIGGER trg_user_roles_upd AFTER UPDATE ON user_roles
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_user_roles();

DROP TRIGGER IF EXISTS trg_auth_roles_status ON auth_roles;
CREATE TRIGGER trg_auth_roles_status AFTER UPDATE ON auth_roles
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION rbac_bump_on_role_status();

INSERT INTO ref_modules (name, display_name, parent_module, default_prefix)
VALUES ('hr_attendance', 'HR Attendance', 'hr', 'ATT'),
       ('hr_payroll', 'HR Payroll', 'hr', 'PAY')
ON CONFLICT (name) DO NOTHING;

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT p.module, p.action::auth_permission_action_enum, p.module || '.' || p.action,
       m.display_name || ' ' || initcap(p.action)
FROM (VALUES
  ('employees', 'view'), ('employees', 'create'), ('employees', 'edit'), ('employees', 'delete'),
  ('employees', 'export'),
  ('hr_department', 'view'), ('hr_department', 'create'), ('hr_department', 'edit'), ('hr_department', 'delete'),
  ('hr_designation', 'view'), ('hr_designation', 'create'), ('hr_designation', 'edit'), ('hr_designation', 'delete'),
  ('hr_attendance', 'view'), ('hr_attendance', 'create'), ('hr_attendance', 'edit'), ('hr_attendance', 'delete'),
  ('hr_attendance', 'approve'), ('hr_attendance', 'export'),
  ('hr_leave', 'view'), ('hr_leave', 'create'), ('hr_leave', 'edit'), ('hr_leave', 'delete'),
  ('hr_leave', 'approve'),
  ('hr_payroll', 'view'), ('hr_payroll', 'create'), ('hr_payroll', 'edit'), ('hr_payroll', 'delete'),
  ('hr_payroll', 'approve'), ('hr_payroll', 'post'), ('hr_payroll', 'export')
) AS p(module, action)
JOIN ref_modules m ON m.name = p.module
ON CONFLICT (module, action) DO NOTHING;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES ('reports', 'Reports', NULL, false)
ON CONFLICT (name) DO NOTHING;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES
       ('finance_reports', 'Finance Reports', 'reports', false),
       ('purchase_reports', 'Purchase Reports', 'reports', false),
       ('sales_reports', 'Sales Reports', 'reports', false),
       ('inventory_reports', 'Inventory Reports', 'reports', false),
       ('hr_reports', 'HR Reports', 'reports', false)
ON CONFLICT (name) DO UPDATE SET parent_module = EXCLUDED.parent_module;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES
       ('rpt_fin_trial_balance', 'Trial Balance Report', 'finance_reports', false),
       ('rpt_fin_vat_rep', 'VAT Report', 'finance_reports', false),
       ('rpt_fin_ec_sales', 'EC Sales List', 'finance_reports', false),
       ('rpt_fin_pl_stmt', 'Profit and Loss Statement', 'finance_reports', false),
       ('rpt_fin_bal_sheet', 'Balance Sheet', 'finance_reports', false),
       ('rpt_fin_srch_entry', 'Search Record by Entry No.', 'finance_reports', false),
       ('rpt_fin_cust_list', 'Customer Listing', 'finance_reports', false),
       ('rpt_fin_crm_list', 'CRM Listing', 'finance_reports', false),
       ('rpt_fin_cust_act', 'Customer Activity Report', 'finance_reports', false),
       ('rpt_fin_margin_anlys', 'Item(s) Sales Margin Analysis', 'finance_reports', false),
       ('rpt_fin_fig_gl', 'Figure By G.L', 'finance_reports', false),
       ('rpt_fin_haulier_accr', 'Haulier Accruals Report', 'finance_reports', false),
       ('rpt_pur_supp_ageing', 'Supplier Ageing Report', 'purchase_reports', false),
       ('rpt_pur_unposted_po', 'Unposted Purchase Orders', 'purchase_reports', false),
       ('rpt_pur_avg_pay_days', 'Supplier Average Payment Days', 'purchase_reports', false),
       ('rpt_pur_grni', 'Goods Received Not Invoiced', 'purchase_reports', false),
       ('rpt_pur_posted_inv', 'Posted Purchase Invoices and Debit Notes', 'purchase_reports', false),
       ('rpt_pur_remittance', 'Remittance Advice', 'purchase_reports', false),
       ('rpt_pur_supp_act', 'Supplier Activity Report', 'purchase_reports', false),
       ('rpt_pur_supp_stmt', 'Supplier Statement', 'purchase_reports', false),
       ('rpt_pur_supp_rebate', 'Supplier Rebate', 'purchase_reports', false),
       ('rpt_pur_cred_ageing', 'Creditors Ageing Report', 'purchase_reports', false),
       ('rpt_sales_comm', 'Salesperson Commission', 'sales_reports', false),
       ('rpt_sales_rebate', 'Customer Rebate', 'sales_reports', false),
       ('rpt_sales_fig_cust', 'Sales Figures By Customer(s)', 'sales_reports', false),
       ('rpt_sales_fig_sp', 'Sales Figures By Salesperson(s)', 'sales_reports', false),
       ('rpt_sales_fig_seg', 'Sales Figures By Buying Group, Segment & Territory', 'sales_reports', false),
       ('rpt_sales_avg_pay', 'Customer Average Payment Days', 'sales_reports', false),
       ('rpt_sales_unposted_so', 'Unposted Sales Orders', 'sales_reports', false),
       ('rpt_sales_unposted_det', 'Unposted Customer Orders Detail - Breakdown by Items (G.L)', 'sales_reports', false),
       ('rpt_sales_posted_inv', 'Posted Sales Invoice and Credit Note', 'sales_reports', false),
       ('rpt_sales_pay_ref', 'Payments and Refunds from Customers', 'sales_reports', false),
       ('rpt_sales_ageing', 'Customer Ageing Report', 'sales_reports', false),
       ('rpt_sales_top_cust', 'Top Customer Sales', 'sales_reports', false),
       ('rpt_sales_stmt', 'Customer Statement', 'sales_reports', false),
       ('rpt_sales_sp_act', 'Salesperson Activity Report', 'sales_reports', false),
       ('rpt_sales_depot_anlys', 'Customer Depot Sales Analysis', 'sales_reports', false),
       ('rpt_sales_no_orders', 'Customer With No Orders', 'sales_reports', false),
       ('rpt_sales_forecast', 'Sales Forecast', 'sales_reports', false),
       ('rpt_sales_prices', 'Customer/Item Prices', 'sales_reports', false),
       ('rpt_sales_login_act', 'Salesperson System Login Activity Report', 'sales_reports', false),
       ('rpt_sales_dist_anlys', 'Inland Distribution Analysis Report', 'sales_reports', false),
       ('rpt_sales_src_order', 'Source Of Sale Order(s)', 'sales_reports', false),
       ('rpt_sales_tickets', 'Support Tickets', 'sales_reports', false),
       ('rpt_stock_availability', 'Stock Availability Report', 'inventory_reports', false),
       ('rpt_inv_summary', 'Stock Summary Report', 'inventory_reports', false),
       ('rpt_inv_fig_item', 'Sales Figures By Item(s)', 'inventory_reports', false),
       ('rpt_inv_pur_supp', 'Item Purchases By Supplier(s)', 'inventory_reports', false),
       ('rpt_inv_seg_anlys', 'Item Sales by Category/Brand/Segment & Territory', 'inventory_reports', false),
       ('rpt_inv_list', 'Inventory List', 'inventory_reports', false),
       ('rpt_inv_raw_mat', 'Raw Material Inventory', 'inventory_reports', false),
       ('rpt_inv_unposted_cust', 'Unposted Customer Orders By Item(s)', 'inventory_reports', false),
       ('rpt_inv_unallocated', 'Unallocated Stock', 'inventory_reports', false),
       ('rpt_inv_cost_price', 'Inventory Cost & Sales Price List', 'inventory_reports', false),
       ('rpt_inv_stats', 'Inventory Statistics', 'inventory_reports', false),
       ('rpt_inv_monthly', 'Monthly Items Sales', 'inventory_reports', false),
       ('rpt_hr_emp_list', 'Employee List', 'hr_reports', false),
       ('rpt_hr_absence', 'Employee Absence Report', 'hr_reports', false),
       ('rpt_hr_benefits', 'Employee Benefits', 'hr_reports', false)
ON CONFLICT (name) DO NOTHING;

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT m.name, a.action, m.name || '.' || a.action, m.display_name || ' ' || initcap(a.action::text)
FROM ref_modules m
CROSS JOIN (VALUES ('view'::auth_permission_action_enum), ('export'::auth_permission_action_enum)) AS a(action)
WHERE m.parent_module IN ('finance_reports', 'purchase_reports', 'sales_reports', 'inventory_reports', 'hr_reports')
ON CONFLICT (module, action) DO NOTHING;

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES ('hr_roles', 'Roles & Permissions', 'hr', false)
ON CONFLICT (name) DO NOTHING;

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT 'hr_roles', a.action, 'hr_roles.' || a.action, 'Roles & Permissions ' || initcap(a.action::text)
FROM (VALUES ('view'::auth_permission_action_enum), ('create'::auth_permission_action_enum),
             ('edit'::auth_permission_action_enum), ('delete'::auth_permission_action_enum)) AS a(action)
ON CONFLICT (module, action) DO NOTHING;
