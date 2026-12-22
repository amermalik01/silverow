// lib/services/dashboard/dashboard-setup.ts
//
// One-time setup applied on first use (also in
// scripts/sql/2026-12-09_company_dashboard.sql and 2026-12-22_manager_dashboards.sql):
//  - permissions "company_dashboard.view", "sales_dashboard.view", "purchase_dashboard.view"
//    (Setup → Roles → Company / Sales Manager / Purchase Manager Dashboard),
//  - table user_dashboard_preferences (each person's own dashboard layout),
//  - default roles "Sales Manager" and "Purchase Manager" in every company.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";

export const COMPANY_DASHBOARD_PERMISSION = "company_dashboard.view" as const;
export const SALES_DASHBOARD_PERMISSION = "sales_dashboard.view" as const;
export const PURCHASE_DASHBOARD_PERMISSION = "purchase_dashboard.view" as const;

/** The extra home page dashboards and their permission. */
const MANAGER_DASHBOARDS = [
  { module: "sales_dashboard", label: "Sales Manager Dashboard", prefix: "SDB", code: SALES_DASHBOARD_PERMISSION, text: "View sales manager dashboard" },
  { module: "purchase_dashboard", label: "Purchase Manager Dashboard", prefix: "PDB", code: PURCHASE_DASHBOARD_PERMISSION, text: "View purchase manager dashboard" },
] as const;

/**
 * Roles every company starts with. Created once per company (never overwritten), so admins can
 * change their permissions or assign them to employees in Setup › Roles. Permissions that don't
 * exist on this system are skipped.
 */
export const DEFAULT_ROLES = [
  {
    code: "SALES_MANAGER",
    name: "Sales Manager",
    description: "Sales Manager dashboard, customers, quotes, orders and sales documents.",
    permissions: [
      SALES_DASHBOARD_PERMISSION,
      "sales.view",
      "customer.view",
      "customer.create",
      "customer.edit",
      "customer.export",
      "crm_lead.view",
      "prospect.view",
      "sales_quotation.view",
      "sales_quotation.create",
      "sales_quotation.edit",
      "sales_order.view",
      "sales_order.create",
      "sales_order.edit",
      "sales_invoice.view",
      "sales_return.view",
      "posted_sales_return.view",
      "product.view",
      "rpt_customer_rebate.view",
    ],
  },
  {
    code: "PURCHASE_MANAGER",
    name: "Purchase Manager",
    description: "Procurement Head: Purchase Manager dashboard, suppliers, purchase orders and purchase documents.",
    permissions: [
      PURCHASE_DASHBOARD_PERMISSION,
      "purchase.view",
      "supplier.view",
      "supplier.create",
      "supplier.edit",
      "supplier.export",
      "srm.view",
      "purchase_order.view",
      "purchase_order.create",
      "purchase_order.edit",
      "purchase_invoice.view",
      "purchase_return.view",
      "posted_purchase_return.view",
      "product.view",
      "inventory.view",
      "rpt_supplier_rebate.view",
    ],
  },
] as const;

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

  for (const d of MANAGER_DASHBOARDS) {
    try {
      await pool.query(
        `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
         SELECT $1::varchar, $2::varchar, $3::varchar, 1, 4, true
         WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
        [d.module, d.label, d.prefix],
      );
      const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [d.code]);
      if (!exists.rowCount) {
        try {
          await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ($1, 'view', $2, $3)`, [d.module, d.code, d.text]);
        } catch {
          await pool.query(`INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), $1, 'view', $2, $3)`, [
            d.module,
            d.code,
            d.text,
          ]);
        }
      }
    } catch (err) {
      console.warn(`[dashboard] could not add the ${d.code} permission:`, err);
    }
  }
}

/**
 * Adds the default "Sales Manager" and "Purchase Manager" roles to a company if it doesn't
 * have them (by code). Runs inside the caller's transaction when a client is given.
 */
export async function ensureDefaultRoles(db: Pick<PoolClient, "query">, companyId: string): Promise<void> {
  for (const role of DEFAULT_ROLES) {
    const existing = await db.query(`SELECT id FROM auth_roles WHERE company_id = $1 AND UPPER(code) = $2 LIMIT 1`, [companyId, role.code]);
    if (existing.rowCount) continue;
    const inserted = await db.query(
      `INSERT INTO auth_roles (company_id, code, name, description, is_system, status)
       VALUES ($1, $2, $3, $4, true, true)
       RETURNING id`,
      [companyId, role.code, role.name, role.description],
    );
    await db.query(
      `INSERT INTO auth_role_permissions (role_id, permission_id)
       SELECT $1, p.id FROM auth_permissions p WHERE p.code = ANY($2::text[])
       ON CONFLICT (role_id, permission_id) DO NOTHING`,
      [inserted.rows[0].id, [...role.permissions]],
    );
  }
}

const rolesReady = new Map<string, Promise<void>>();

/** ensureDefaultRoles once per company per server start (existing companies get the roles on first visit). */
export function ensureCompanyDefaultRoles(companyId: string): Promise<void> {
  let p = rolesReady.get(companyId);
  if (!p) {
    p = (async () => {
      await ensureDashboardSetup();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext('default_roles'), hashtext($1))", [companyId]);
        await ensureDefaultRoles(client, companyId);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    })().catch((err) => {
      rolesReady.delete(companyId);
      console.warn("[dashboard] could not add the default roles:", err);
    });
    rolesReady.set(companyId, p);
  }
  return p;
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
