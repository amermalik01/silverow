// lib/services/auth/permission.service.ts

import { runQuery } from "@/lib/db";
import { PermissionCacheService } from "@/lib/services/auth/permission-cache.service";
import type {
  PermissionScope,
  RbacCatalog,
  RbacModule,
  RbacPermission,
  UserAccess,
} from "@/types/rbac";

export class PermissionService {
  /**
   * CATALOG
   */
  static async catalog(): Promise<RbacCatalog> {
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
      SELECT (is_platform_admin IS TRUE OR role = 'admin') AS is_admin
      FROM users
      WHERE id = $1
        AND company_id = $2
        AND status = 'active'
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