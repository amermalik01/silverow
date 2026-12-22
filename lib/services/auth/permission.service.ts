// lib/services/auth/permission.service.ts

import { runQuery } from "@/lib/db";
import { PermissionCacheService } from "@/lib/services/auth/permission-cache.service";
import { ensureDashboardSetup } from "@/lib/services/dashboard/dashboard-setup";
import { ensureFaReportPermission } from "@/lib/services/fixed-assets/fa-report.service";
import { ensureFaPermissions } from "@/lib/services/fixed-assets/fa-permissions";
import { ensurePartyPermissions } from "@/lib/services/parties/party-access";
import { ensureItemPermissions } from "@/lib/services/inventory/item-access";
import { ensureFinancePermissions } from "@/lib/services/finance/finance-access";
import { ensureRebateReportPermissions } from "@/lib/services/rebates/rebate-report.service";
import type {
  PermissionScope,
  RbacCatalog,
  RbacModule,
  RbacPermission,
  UserAccess,
} from "@/types/rbac";

/** Values of users.role that mean "company super admin". */
export const COMPANY_ADMIN_ROLES = [
  "admin",
  "super_admin",
  "superadmin",
  "super admin",
  "company_admin",
  "owner",
];

/** System role codes (auth_roles.is_system) that also mean full access. */
export const COMPANY_ADMIN_ROLE_CODES = [
  "admin",
  "super_admin",
  "superadmin",
  "company_admin",
  "owner",
];

/**
 * SQL boolean: is user `alias` a company super admin (or platform admin)?
 * Super admins skip every role-permission check (pages and APIs); only
 * other users (managers, staff) are limited by their roles.
 */
export function companyAdminSql(alias = "u"): string {
  const roles = COMPANY_ADMIN_ROLES.map((r) => `'${r}'`).join(", ");
  const codes = COMPANY_ADMIN_ROLE_CODES.map((r) => `'${r}'`).join(", ");
  return `(
    ${alias}.is_platform_admin IS TRUE
    OR LOWER(TRIM(COALESCE(${alias}.role, ''))) IN (${roles})
    OR EXISTS (
      SELECT 1
      FROM user_roles adm_ur
      INNER JOIN auth_roles adm_r
        ON adm_r.id = adm_ur.role_id
       AND adm_r.company_id = adm_ur.company_id
       AND adm_r.status = true
      WHERE adm_ur.user_id = ${alias}.id
        AND adm_ur.company_id = ${alias}.company_id
        AND adm_r.is_system = true
        AND LOWER(adm_r.code) IN (${codes})
    )
  )`;
}

export class PermissionService {
  /**
   * CATALOG
   */
  static async catalog(): Promise<RbacCatalog> {
    // Makes sure "Company Dashboard → View" is listed on the Roles screen.
    await ensureDashboardSetup();
    // Makes sure "Fixed Asset Reports → View / Export" is listed too.
    await ensureFaReportPermission();
    // ... and "Fixed Assets → View / Add / Edit / Delete / Post".
    await ensureFaPermissions();
    // ... and the party areas: View / Add / Edit / Delete / Convert / Export.
    await ensurePartyPermissions();
    // ... and Items: View / Add / Edit / Delete / Export.
    await ensureItemPermissions();
    // ... and the Finance areas: View / Add / Edit / Delete / Post.
    await ensureFinancePermissions();
    // ... and Customer / Supplier Rebate Report: View / Export.
    await ensureRebateReportPermissions();

    const [modules, permissions] = await Promise.all([
      runQuery<RbacModule>(
        `
        SELECT name, display_name, parent_module
        FROM ref_modules
        WHERE status = true
        ORDER BY id
        `,
      ),
      runQuery<RbacPermission>(
        `
        SELECT p.id, p.module, p.action, p.code, p.display_name
        FROM auth_permissions p
        INNER JOIN ref_modules m ON m.name = p.module AND m.status = true
        ORDER BY m.id, p.action
        `,
      ),
    ]);

    return { modules: modules.rows, permissions: permissions.rows };
  }

  /**
   * USER ACCESS
   */
  static async getUserAccess(
    userId: string,
    companyId: string,
  ): Promise<UserAccess | null> {
    const cached = await PermissionCacheService.get(userId, companyId);

    if (cached.hit) return cached.access;

    const access = await this.loadUserAccess(userId, companyId);

    if (cached.version !== null) {
      await PermissionCacheService.set(userId, companyId, cached.version, access);
    }

    return access;
  }

  private static async loadUserAccess(
    userId: string,
    companyId: string,
  ): Promise<UserAccess | null> {
    const user = await runQuery<{ is_admin: boolean }>(
      `
      SELECT ${companyAdminSql("u")} AS is_admin
      FROM users u
      WHERE u.id = $1
        AND u.company_id = $2
        AND u.status = 'active'
      `,
      [userId, companyId],
    );

    if (!user.rows[0]) {
      return null;
    }

    const grants = await runQuery<{ code: string; scope: PermissionScope }>(
      `
      SELECT p.code, MAX(rp.scope)::text AS scope
      FROM user_roles ur
      INNER JOIN auth_roles r
        ON r.id = ur.role_id
       AND r.company_id = ur.company_id
       AND r.status = true
      INNER JOIN auth_role_permissions rp ON rp.role_id = r.id
      INNER JOIN auth_permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = $1
        AND ur.company_id = $2
      GROUP BY p.code
      `,
      [userId, companyId],
    );

    return {
      userId,
      companyId,
      isAdmin: user.rows[0].is_admin,
      permissions: new Map(grants.rows.map((g) => [g.code, g.scope])),
    };
  }
}


/* import { pool } from "@/lib/db";

export class PermissionService {


  static async list() {
    const result = await pool.query(`
      SELECT 
        p.id, 
        p.module, 
        m.parent_module, 
        m.display_name AS module_display_name,
        p.action, 
        p.code, 
        p.display_name 
      FROM auth_permissions p
      LEFT JOIN ref_modules m ON p.module = m.name
      ORDER BY m.parent_module NULLS FIRST, p.module, p.action
    `);

    return result.rows;
  }

  static async byModule(module: string) {
    const result = await pool.query(
      `
      SELECT *
      FROM auth_permissions
      WHERE module = $1
      ORDER BY action
      `,
      [module],
    );

    return result.rows;
  }

  static async getUserPermissions(
    userId: string,
  ): Promise<string[]> {
    const result = await pool.query(
      `
      SELECT DISTINCT p.code

      FROM user_roles ur

      INNER JOIN auth_role_permissions rp
        ON rp.role_id = ur.role_id

      INNER JOIN auth_permissions p
        ON p.id = rp.permission_id

      WHERE ur.user_id = $1
      `,
      [userId],
    );

    return result.rows.map((r) => r.code);
  }
} */