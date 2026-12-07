// lib/services/auth/role.service.ts

import { pool, runQuery } from "@/lib/db";
import { PermissionCacheService } from "@/lib/services/auth/permission-cache.service";
import type { RoleInput } from "@/lib/validations/role.schema";
import type { RbacRole } from "@/types/rbac";

const ROLE_COLUMNS = `
  r.id, r.code, r.name, r.description, r.is_system, r.status,
  (SELECT COUNT(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS user_count,
  (SELECT COUNT(*)::int FROM auth_role_permissions rp WHERE rp.role_id = r.id) AS permission_count
`;

function toCode(name: string): string {
  const code = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);

  return code || `ROLE_${Date.now()}`;
}

export class RoleService {
  /**
   * LIST
   */
  static async list(companyId: string): Promise<RbacRole[]> {
    const result = await runQuery<RbacRole>(
      `
      SELECT ${ROLE_COLUMNS}
      FROM auth_roles r
      WHERE r.company_id = $1
      ORDER BY r.name
      `,
      [companyId],
    );

    return result.rows;
  }

  /**
   * CREATE ROLE
   */
  static async create(companyId: string, payload: RoleInput): Promise<RbacRole> {
    const result = await runQuery<RbacRole>(
      `
      WITH inserted AS (
        INSERT INTO auth_roles (company_id, code, name, description)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      )
      SELECT r.id, r.code, r.name, r.description, r.is_system, r.status,
             0 AS user_count, 0 AS permission_count
      FROM inserted r
      `,
      [companyId, toCode(payload.name), payload.name, payload.description || null],
    );

    return result.rows[0];
  }

  /**
   * UPDATE ROLE
   */
  static async update(
    companyId: string,
    roleId: string,
    payload: RoleInput,
  ): Promise<RbacRole | null> {
    const result = await runQuery<{ id: string }>(
      `
      UPDATE auth_roles
      SET name = $3, description = $4
      WHERE id = $1 AND company_id = $2
      RETURNING id
      `,
      [roleId, companyId, payload.name, payload.description || null],
    );

    if (!result.rows[0]) {
      return null;
    }

    return this.find(companyId, roleId);
  }

  /**
   * FIND ROLE
   */
  static async find(companyId: string, roleId: string): Promise<RbacRole | null> {
    const result = await runQuery<RbacRole>(
      `
      SELECT ${ROLE_COLUMNS}
      FROM auth_roles r
      WHERE r.id = $1 AND r.company_id = $2
      `,
      [roleId, companyId],
    );

    return result.rows[0] ?? null;
  }

  /**
   * DELETE ROLE
   */
  static async remove(
    companyId: string,
    roleId: string,
  ): Promise<"deleted" | "not_found" | "system" | "in_use"> {
    const role = await this.find(companyId, roleId);

    if (!role) return "not_found";
    if (role.is_system) return "system";
    if (role.user_count > 0) return "in_use";

    await runQuery(
      `
      DELETE FROM auth_roles
      WHERE id = $1 AND company_id = $2
      `,
      [roleId, companyId],
    );

    return "deleted";
  }

  /**
   * GET PERMISSIONS
   */
  static async getPermissions(
    companyId: string,
    roleId: string,
  ): Promise<string[] | null> {
    const role = await this.find(companyId, roleId);

    if (!role) {
      return null;
    }

    const result = await runQuery<{ permission_id: string }>(
      `
      SELECT permission_id
      FROM auth_role_permissions
      WHERE role_id = $1
      `,
      [roleId],
    );

    return result.rows.map((r) => r.permission_id);
  }

  /**
   * ASSIGN PERMISSIONS
   */
  static async assignPermissions(
    companyId: string,
    roleId: string,
    permissionIds: string[],
  ): Promise<boolean> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const role = await client.query(
        `
        SELECT id
        FROM auth_roles
        WHERE id = $1 AND company_id = $2
        FOR UPDATE
        `,
        [roleId, companyId],
      );

      if (!role.rows[0]) {
        await client.query("ROLLBACK");
        return false;
      }

      await client.query(
        `
        DELETE FROM auth_role_permissions
        WHERE role_id = $1
          AND permission_id <> ALL($2::uuid[])
        `,
        [roleId, permissionIds],
      );

      await client.query(
        `
        INSERT INTO auth_role_permissions (role_id, permission_id)
        SELECT $1, p.id
        FROM auth_permissions p
        WHERE p.id = ANY($2::uuid[])
        ON CONFLICT (role_id, permission_id) DO NOTHING
        `,
        [roleId, permissionIds],
      );

      await client.query("COMMIT");
      await PermissionCacheService.invalidateCompany(companyId);

      return true;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * ASSIGN ROLE TO USER
   */
  static async assignUserRole(
    companyId: string,
    userId: string,
    roleId: string,
  ): Promise<void> {
    await runQuery(
      `
      INSERT INTO user_roles (company_id, user_id, role_id)
      SELECT $1, u.id, r.id
      FROM users u
      INNER JOIN auth_roles r ON r.company_id = u.company_id
      WHERE u.id = $2 AND r.id = $3 AND u.company_id = $1
      ON CONFLICT (user_id, role_id) DO NOTHING
      `,
      [companyId, userId, roleId],
    );

    await PermissionCacheService.invalidateCompany(companyId);
  }
}


/* import { pool } from "@/lib/db";

export class RoleService {

  static async list(companyId: string) {
    const result = await pool.query(
      `
      SELECT *
      FROM auth_roles
      WHERE company_id = $1
      ORDER BY name
      `,
      [companyId],
    );

    return result.rows;
  }


  static async create(
    companyId: string,
    payload: {
      code: string;
      name: string;
      description?: string;
    },
  ) {
    const result = await pool.query(
      `
      INSERT INTO auth_roles (
        company_id,
        code,
        name,
        description
      )
      VALUES ($1,$2,$3,$4)
      RETURNING *
      `,
      [companyId, payload.code, payload.name, payload.description || null],
    );

    return result.rows[0];
  }


  static async getPermissions(roleId: string): Promise<string[]> {
    const result = await pool.query(
      `
    SELECT permission_id
    FROM auth_role_permissions
    WHERE role_id = $1
    `,
      [roleId],
    );

    return result.rows.map((r) => r.permission_id);
  }


  static async assignPermissions(roleId: string, permissionIds: string[]) {
    await pool.query(
      `
      DELETE FROM auth_role_permissions
      WHERE role_id = $1
      `,
      [roleId],
    );

    for (const permissionId of permissionIds) {
      await pool.query(
        `
        INSERT INTO auth_role_permissions (
          role_id,
          permission_id
        )
        VALUES ($1,$2)
        `,
        [roleId, permissionId],
      );
    }
  }


  static async assignUserRole(
    companyId: string,
    userId: string,
    roleId: string,
  ) {
    await pool.query(
      `
      INSERT INTO user_roles (
        company_id,
        user_id,
        role_id
      )
      VALUES ($1,$2,$3)
      ON CONFLICT (user_id, role_id)
      DO NOTHING
      `,
      [companyId, userId, roleId],
    );
  }
} */
