// lib/services/dashboard/dashboard-setup.ts
//
// One-time setup applied on first use (also in
// scripts/sql/2026-12-09_company_dashboard.sql):
//  - permission "company_dashboard.view" (Setup → Roles → Company Dashboard),
//  - table user_dashboard_preferences (each person's own dashboard layout).

import { pool } from "@/lib/db";

export const COMPANY_DASHBOARD_PERMISSION = "company_dashboard.view" as const;

let ready: Promise<void> | null = null;

async function run(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_dashboard_preferences (
      user_id uuid NOT NULL,
      company_id uuid NOT NULL,
      widgets jsonb NOT NULL DEFAULT '[]'::jsonb,
      notes text,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, company_id)
    )
  `);

  try {
    await pool.query(`
      INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
      SELECT 'company_dashboard', 'Company Dashboard', 'CDB', 1, 4, true
      WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = 'company_dashboard')
    `);

    const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [
      COMPANY_DASHBOARD_PERMISSION,
    ]);

    if (!exists.rowCount) {
      const insert = (withId: boolean) =>
        pool.query(
          `
          INSERT INTO auth_permissions (${withId ? "id, " : ""}module, action, code, display_name)
          VALUES (${withId ? "gen_random_uuid(), " : ""}'company_dashboard', 'view', $1, 'View company dashboard')
          `,
          [COMPANY_DASHBOARD_PERMISSION],
        );

      try {
        await insert(false);
      } catch {
        // auth_permissions.id has no default on some databases.
        await insert(true);
      }
    }
  } catch (err) {
    console.warn("[dashboard] could not add the company_dashboard.view permission:", err);
  }
}

export function ensureDashboardSetup(): Promise<void> {
  if (!ready) {
    ready = run().catch((err) => {
      ready = null;
      console.warn("[dashboard] setup failed:", err);
    });
  }

  return ready;
}
