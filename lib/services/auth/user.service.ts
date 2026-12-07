// lib/services/auth/user.service.ts

import bcrypt from "bcryptjs";
import type { PoolClient } from "pg";

import { pool, runQuery } from "@/lib/db";
import { PermissionCacheService } from "@/lib/services/auth/permission-cache.service";
import type { CreateUserInput, UpdateUserInput } from "@/lib/validations/user.schema";
import type { EmployeeOption, RbacUser } from "@/types/rbac";

export type UserWriteResult =
  | { ok: true; id: string }
  | {
      ok: false;
      reason: "not_found" | "email_taken" | "employee_not_found" | "employee_taken" | "self_disable";
    };

async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function emailTaken(client: PoolClient, email: string, exceptId: string | null) {
  const result = await client.query(
    `
    SELECT 1
    FROM users
    WHERE lower(email) = lower($1)
      AND ($2::uuid IS NULL OR id <> $2)
    `,
    [email, exceptId],
  );

  return (result.rowCount ?? 0) > 0;
}

async function checkEmployee(
  client: PoolClient,
  companyId: string,
  employeeId: string | null,
  userId: string | null,
): Promise<"ok" | "employee_not_found" | "employee_taken"> {
  if (!employeeId) return "ok";

  const result = await client.query<{ linked: boolean }>(
    `
    SELECT EXISTS (
      SELECT 1 FROM users u
      WHERE u.employee_id = e.id
        AND ($3::uuid IS NULL OR u.id <> $3)
    ) AS linked
    FROM employees e
    WHERE e.id = $1 AND e.company_id = $2
    `,
    [employeeId, companyId, userId],
  );

  if (!result.rows[0]) return "employee_not_found";

  return result.rows[0].linked ? "employee_taken" : "ok";
}

async function setRoles(client: PoolClient, companyId: string, userId: string, roleIds: string[]) {
  await client.query(
    `
    DELETE FROM user_roles
    WHERE user_id = $1
      AND company_id = $2
      AND role_id <> ALL($3::uuid[])
    `,
    [userId, companyId, roleIds],
  );

  await client.query(
    `
    INSERT INTO user_roles (company_id, user_id, role_id)
    SELECT $2, $1, r.id
    FROM auth_roles r
    WHERE r.company_id = $2
      AND r.id = ANY($3::uuid[])
    ON CONFLICT (user_id, role_id) DO NOTHING
    `,
    [userId, companyId, roleIds],
  );
}

export class UserService {
  /**
   * LIST
   */
  static async list(companyId: string): Promise<RbacUser[]> {
    const result = await runQuery<RbacUser>(
      `
      SELECT
        u.id,
        u.name,
        u.email,
        u.status,
        (u.role = 'admin') AS is_admin,
        u.employee_id,
        COALESCE(NULLIF(e.display_name, ''), NULLIF(CONCAT_WS(' ', e.first_name, e.last_name), '')) AS employee_name,
        COALESCE(
          json_agg(json_build_object('id', r.id, 'name', r.name) ORDER BY r.name)
            FILTER (WHERE r.id IS NOT NULL),
          '[]'
        ) AS roles
      FROM users u
      LEFT JOIN employees e ON e.id = u.employee_id
      LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.company_id = u.company_id
      LEFT JOIN auth_roles r ON r.id = ur.role_id
      WHERE u.company_id = $1
      GROUP BY u.id, e.display_name, e.first_name, e.last_name
      ORDER BY u.name NULLS LAST, u.email
      `,
      [companyId],
    );

    return result.rows;
  }

  /**
   * EMPLOYEE OPTIONS
   */
  static async employeeOptions(companyId: string): Promise<EmployeeOption[]> {
    const result = await runQuery<EmployeeOption>(
      `
      SELECT
        e.id,
        COALESCE(NULLIF(e.display_name, ''), CONCAT_WS(' ', e.first_name, e.last_name)) AS name,
        e.employee_code,
        u.id AS user_id
      FROM employees e
      LEFT JOIN users u ON u.employee_id = e.id AND u.company_id = e.company_id
      WHERE e.company_id = $1
      ORDER BY name
      `,
      [companyId],
    );

    return result.rows;
  }

  /**
   * CREATE USER
   */
  static async create(companyId: string, input: CreateUserInput): Promise<UserWriteResult> {
    return withTransaction(async (client) => {
      if (await emailTaken(client, input.email, null)) {
        return { ok: false, reason: "email_taken" };
      }

      const employee = await checkEmployee(client, companyId, input.employee_id, null);

      if (employee !== "ok") return { ok: false, reason: employee };

      const passwordHash = await bcrypt.hash(input.password, 10);

      const inserted = await client.query<{ id: string }>(
        `
        INSERT INTO users (email, password_hash, name, company_id, role, status, employee_id)
        VALUES ($1, $2, $3, $4, 'user', 'active', $5)
        RETURNING id
        `,
        [input.email, passwordHash, input.name, companyId, input.employee_id],
      );

      const id = inserted.rows[0].id;

      await setRoles(client, companyId, id, input.role_ids);

      return { ok: true, id };
    });
  }

  /**
   * UPDATE USER
   */
  static async update(
    companyId: string,
    actorId: string,
    userId: string,
    input: UpdateUserInput,
  ): Promise<UserWriteResult> {
    const result = await withTransaction<UserWriteResult>(async (client) => {
      const current = await client.query<{ status: string }>(
        `
        SELECT status
        FROM users
        WHERE id = $1 AND company_id = $2
        FOR UPDATE
        `,
        [userId, companyId],
      );

      if (!current.rows[0]) return { ok: false, reason: "not_found" };

      if (userId === actorId && input.status === "inactive") {
        return { ok: false, reason: "self_disable" };
      }

      if (await emailTaken(client, input.email, userId)) {
        return { ok: false, reason: "email_taken" };
      }

      const employee = await checkEmployee(client, companyId, input.employee_id, userId);

      if (employee !== "ok") return { ok: false, reason: employee };

      const passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null;
      const signOut = passwordHash !== null || (current.rows[0].status === "active" && input.status === "inactive");

      await client.query(
        `
        UPDATE users
        SET name = $3,
            email = $4,
            employee_id = $5,
            status = $6,
            password_hash = COALESCE($7, password_hash),
            token_version = token_version + CASE WHEN $8 THEN 1 ELSE 0 END,
            updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [userId, companyId, input.name, input.email, input.employee_id, input.status, passwordHash, signOut],
      );

      await setRoles(client, companyId, userId, input.role_ids);

      return { ok: true, id: userId };
    });

    if (result.ok) await PermissionCacheService.invalidateCompany(companyId);

    return result;
  }
}
