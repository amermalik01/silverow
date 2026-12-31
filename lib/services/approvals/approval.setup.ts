import { pool } from "@/lib/db";

let ready: Promise<void> | null = null;

async function run(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS approval_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      document_type varchar(60) NOT NULL,
      approval_required boolean NOT NULL DEFAULT false,
      criteria_value numeric(14, 2),
      updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT approval_rules_company_doc_key UNIQUE (company_id, document_type)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS approval_rule_approvers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      rule_id uuid NOT NULL REFERENCES approval_rules(id) ON DELETE CASCADE,
      company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT approval_rule_approvers_rule_emp_key UNIQUE (rule_id, employee_id)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS approval_rule_approvers_company_idx
      ON approval_rule_approvers (company_id, employee_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS approval_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      document_type varchar(60) NOT NULL,
      record_id uuid NOT NULL,
      record_no varchar(60) NOT NULL,
      title varchar(200) NOT NULL,
      summary text,
      requester_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
      requester_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      status varchar(20) NOT NULL DEFAULT 'pending',
      amount numeric(14, 2),
      currency varchar(10),
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      decided_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      decided_by_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
      decided_at timestamptz,
      decision_note text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT approval_requests_company_doc_rec_key UNIQUE (company_id, document_type, record_id),
      CONSTRAINT approval_requests_status_check
        CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'))
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS approval_requests_company_status_idx
      ON approval_requests (company_id, status, created_at DESC)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS approval_request_assignees (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      request_id uuid NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
      company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT approval_request_assignees_req_emp_key UNIQUE (request_id, employee_id)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS approval_request_assignees_user_idx
      ON approval_request_assignees (company_id, user_id)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS approval_request_assignees_emp_idx
      ON approval_request_assignees (company_id, employee_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS approval_activity_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      request_id uuid REFERENCES approval_requests(id) ON DELETE CASCADE,
      document_type varchar(60) NOT NULL,
      record_id uuid NOT NULL,
      action varchar(30) NOT NULL,
      actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      actor_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
      actor_name varchar(150),
      note text,
      details jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT approval_activity_logs_action_check
        CHECK (action IN ('submitted', 'resubmitted', 'approved', 'rejected', 'cancelled', 'reopened', 'rule_updated'))
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS approval_activity_logs_request_idx
      ON approval_activity_logs (request_id, created_at DESC)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS approval_activity_logs_company_doc_idx
      ON approval_activity_logs (company_id, document_type, record_id, created_at DESC)
  `);

  try {
    await pool.query(`
      INSERT INTO ref_modules (name, display_name, parent_module, default_prefix, is_sequence_required)
      VALUES ('hr_approvals', 'Approvals', 'hr', 'APR', false)
      ON CONFLICT (name) DO NOTHING
    `);

    for (const action of ["view", "edit"] as const) {
      const code = `hr_approvals.${action}`;
      const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
      if (!exists.rowCount) {
        const displayName = action === "view" ? "Approvals View" : "Approvals Edit";
        try {
          await pool.query(
            `INSERT INTO auth_permissions (module, action, code, display_name)
             VALUES ('hr_approvals', $1::auth_permission_action_enum, $2, $3)
             ON CONFLICT (module, action) DO NOTHING`,
            [action, code, displayName],
          );
        } catch {
          await pool.query(
            `INSERT INTO auth_permissions (id, module, action, code, display_name)
             VALUES (gen_random_uuid(), 'hr_approvals', $1::auth_permission_action_enum, $2, $3)
             ON CONFLICT (module, action) DO NOTHING`,
            [action, code, displayName],
          );
        }
      }
    }
  } catch (err) {
    console.warn("[approvals] could not seed permissions:", err);
  }
}

export function ensureApprovalSetup(): Promise<void> {
  if (!ready) {
    ready = run().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
