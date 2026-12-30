// lib/services/auth/user.service.ts
//
// Sign-in accounts (users). This is the single place logins are created and
// changed: the Users & Roles screen, the employee "Login" card and the
// "Give this employee a login" switch on a new employee all come here.
//
// Rules:
//  - one login per employee, one employee per login, unique email;
//  - roles come from user_roles; users.role only carries the
//    "Company admin" flag ('admin' = full access, otherwise 'user');
//  - only a company admin can grant or remove "Company admin";
//  - the last active company admin can't be removed or blocked;
//  - passwords set by someone else are temporary: the person must change
//    it at their next sign-in.

import bcrypt from "bcryptjs";
import type { PoolClient } from "pg";

import { pool, runQuery } from "@/lib/db";
import {
  COMPANY_ADMIN_ROLES,
  companyAdminSql,
} from "@/lib/services/auth/permission.service";
import { PasswordPolicyService } from "@/lib/services/auth/password-policy.service";
import { PermissionCacheService } from "@/lib/services/auth/permission-cache.service";
import { SessionStateService } from "@/lib/services/auth/session-state.service";
import { ensureUserColumns } from "@/lib/services/auth/user-columns";
import type { CreateUserInput, UpdateUserInput } from "@/lib/validations/user.schema";
import type { EmployeeOption, RbacUser } from "@/types/rbac";

export type UserFailReason =
  | "not_found"
  | "email_taken"
  | "employee_not_found"
  | "employee_taken"
  | "self_disable"
  | "last_admin"
  | "admin_only"
  | "wrong_password"
  | "password_policy"
  | "same_password";

/** `message` explains a password_policy failure (the company's Password Settings). */
export type UserWriteResult = { ok: true; id: string } | { ok: false; reason: UserFailReason; message?: string };

/** Who is making the change. */
export interface UserActor {
  userId: string;
  isAdmin: boolean;
}

const ADMIN_ROLE_LIST = COMPANY_ADMIN_ROLES.map((r) => `'${r}'`).join(", ");
/** users.role holds the "Company admin" flag. */
const ROLE_IS_ADMIN = (alias: string) => `LOWER(TRIM(COALESCE(${alias}.role, ''))) IN (${ADMIN_ROLE_LIST})`;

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

/** Other active company admins besides `userId`. */
async function otherActiveAdmins(client: PoolClient, companyId: string, userId: string): Promise<number> {
  const result = await client.query<{ n: number }>(
    `
    SELECT COUNT(*)::int AS n
    FROM users u
    WHERE u.company_id = $1
      AND u.id <> $2
      AND u.status = 'active'
      AND ${companyAdminSql("u")}
    `,
    [companyId, userId],
  );

  return result.rows[0]?.n ?? 0;
}

const USER_SELECT = `
  SELECT
    u.id,
    u.name,
    u.email,
    u.status,
    ${companyAdminSql("u")} AS is_admin,
    ${ROLE_IS_ADMIN("u")} AS admin_flag,
    u.employee_id,
    e.employee_code,
    COALESCE(NULLIF(e.display_name, ''), NULLIF(CONCAT_WS(' ', e.first_name, e.last_name), '')) AS employee_name,
    u.must_change_password,
    u.last_login_at,
    COALESCE(u.mfa_enabled, false) AS mfa_enabled,
    (u.locked_until IS NOT NULL AND u.locked_until > now()) AS is_locked,
    COALESCE(
      json_agg(json_build_object('id', r.id, 'name', r.name) ORDER BY r.name)
        FILTER (WHERE r.id IS NOT NULL),
      '[]'
    ) AS roles
  FROM users u
  LEFT JOIN employees e ON e.id = u.employee_id
  LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.company_id = u.company_id
  LEFT JOIN auth_roles r ON r.id = ur.role_id
`;
const USER_GROUP = `GROUP BY u.id, e.display_name, e.first_name, e.last_name, e.employee_code`;

/** Insert a login inside an existing transaction (also used when creating an employee). */
export async function insertUser(
  client: PoolClient,
  companyId: string,
  input: CreateUserInput,
): Promise<UserWriteResult> {
  await ensureUserColumns();

  if (await emailTaken(client, input.email, null)) {
    return { ok: false, reason: "email_taken" };
  }

  const employee = await checkEmployee(client, companyId, input.employee_id, null);

  if (employee !== "ok") return { ok: false, reason: employee };

  const problem = await PasswordPolicyService.validate(companyId, input.password, { email: input.email, name: input.name });
  if (problem) return { ok: false, reason: "password_policy", message: problem };

  const passwordHash = await bcrypt.hash(input.password, 10);

  const inserted = await client.query<{ id: string }>(
    `
    INSERT INTO users (email, password_hash, name, company_id, role, status, employee_id, must_change_password, password_changed_at)
    VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, now())
    RETURNING id
    `,
    [
      input.email,
      passwordHash,
      input.name,
      companyId,
      input.is_company_admin ? "admin" : "user",
      input.employee_id,
      input.must_change_password,
    ],
  );

  const id = inserted.rows[0].id;

  await setRoles(client, companyId, id, input.role_ids);

  return { ok: true, id };
}

export class UserService {
  /**
   * LIST
   */
  static async list(companyId: string): Promise<RbacUser[]> {
    await ensureUserColumns();

    const result = await runQuery<RbacUser>(
      `
      ${USER_SELECT}
      WHERE u.company_id = $1
      ${USER_GROUP}
      ORDER BY u.name NULLS LAST, u.email
      `,
      [companyId],
    );

    return result.rows;
  }

  /**
   * ONE USER
   */
  static async find(companyId: string, userId: string): Promise<RbacUser | null> {
    await ensureUserColumns();

    const result = await runQuery<RbacUser>(
      `
      ${USER_SELECT}
      WHERE u.company_id = $1 AND u.id = $2
      ${USER_GROUP}
      `,
      [companyId, userId],
    );

    return result.rows[0] ?? null;
  }

  /**
   * LOGIN OF AN EMPLOYEE (null when the employee has none)
   */
  static async forEmployee(companyId: string, employeeId: string): Promise<RbacUser | null> {
    await ensureUserColumns();

    const result = await runQuery<RbacUser>(
      `
      ${USER_SELECT}
      WHERE u.company_id = $1 AND u.employee_id = $2
      ${USER_GROUP}
      LIMIT 1
      `,
      [companyId, employeeId],
    );

    return result.rows[0] ?? null;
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
        COALESCE(NULLIF(e.work_email, ''), NULLIF(e.email, '')) AS email,
        e.status,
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
  static async create(companyId: string, actor: UserActor, input: CreateUserInput): Promise<UserWriteResult> {
    if (input.is_company_admin && !actor.isAdmin) return { ok: false, reason: "admin_only" };

    const result = await withTransaction((client) => insertUser(client, companyId, input));

    if (result.ok) await PermissionCacheService.invalidateCompany(companyId);

    return result;
  }

  /**
   * UPDATE USER (details, employee link, roles, status, Company admin flag)
   */
  static async update(
    companyId: string,
    actor: UserActor,
    userId: string,
    input: UpdateUserInput,
  ): Promise<UserWriteResult> {
    await ensureUserColumns();

    const result = await withTransaction<UserWriteResult>(async (client) => {
      const current = await client.query<{ status: string; admin_flag: boolean; is_admin: boolean }>(
        `
        SELECT u.status, ${ROLE_IS_ADMIN("u")} AS admin_flag, ${companyAdminSql("u")} AS is_admin
        FROM users u
        WHERE u.id = $1 AND u.company_id = $2
        FOR UPDATE
        `,
        [userId, companyId],
      );

      const row = current.rows[0];

      if (!row) return { ok: false, reason: "not_found" };

      if (userId === actor.userId && input.status === "inactive") {
        return { ok: false, reason: "self_disable" };
      }

      const adminChange =
        input.is_company_admin !== undefined && input.is_company_admin !== row.admin_flag;

      if (adminChange && !actor.isAdmin) return { ok: false, reason: "admin_only" };

      const losingAdmin =
        row.is_admin &&
        row.status === "active" &&
        ((adminChange && input.is_company_admin === false) || input.status === "inactive");

      if (losingAdmin && (await otherActiveAdmins(client, companyId, userId)) === 0) {
        return { ok: false, reason: "last_admin" };
      }

      if (await emailTaken(client, input.email, userId)) {
        return { ok: false, reason: "email_taken" };
      }

      const employee = await checkEmployee(client, companyId, input.employee_id, userId);

      if (employee !== "ok") return { ok: false, reason: employee };

      if (input.password) {
        const problem = await PasswordPolicyService.validate(companyId, input.password, { email: input.email, name: input.name });
        if (problem) return { ok: false, reason: "password_policy", message: problem };
      }

      const passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null;
      const signOut = passwordHash !== null || (row.status === "active" && input.status === "inactive");
      const newRole = adminChange ? (input.is_company_admin ? "admin" : "user") : null;

      await client.query(
        `
        UPDATE users
        SET name = $3,
            email = $4,
            employee_id = $5,
            status = $6,
            password_hash = COALESCE($7, password_hash),
            must_change_password = CASE WHEN $7::text IS NOT NULL THEN $9 ELSE must_change_password END,
            password_changed_at = CASE WHEN $7::text IS NOT NULL THEN now() ELSE password_changed_at END,
            failed_login_count = CASE WHEN $7::text IS NOT NULL THEN 0 ELSE failed_login_count END,
            locked_until = CASE WHEN $7::text IS NOT NULL THEN NULL ELSE locked_until END,
            role = COALESCE($10, role),
            token_version = token_version + CASE WHEN $8 THEN 1 ELSE 0 END,
            keep_session_id = CASE WHEN $8 THEN NULL ELSE keep_session_id END,
            updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [
          userId,
          companyId,
          input.name,
          input.email,
          input.employee_id,
          input.status,
          passwordHash,
          signOut,
          input.must_change_password,
          newRole,
        ],
      );

      await setRoles(client, companyId, userId, input.role_ids);

      return { ok: true, id: userId };
    });

    if (result.ok) {
      await PermissionCacheService.invalidateCompany(companyId);
      await SessionStateService.forget([userId]);
    }

    return result;
  }

  /**
   * RESET PASSWORD (by an admin / HR). Temporary by default.
   */
  static async resetPassword(
    companyId: string,
    userId: string,
    password: string,
    mustChange: boolean,
  ): Promise<UserWriteResult> {
    await ensureUserColumns();

    const who = await runQuery<{ email: string; name: string }>(`SELECT email, name FROM users WHERE id = $1 AND company_id = $2`, [userId, companyId]);
    if (!who.rows[0]) return { ok: false, reason: "not_found" };
    const problem = await PasswordPolicyService.validate(companyId, password, who.rows[0]);
    if (problem) return { ok: false, reason: "password_policy", message: problem };

    // Also unlocks a login locked by failed sign-ins, and signs it out everywhere
    const hash = await bcrypt.hash(password, 10);
    const result = await runQuery<{ id: string }>(
      `
      UPDATE users
      SET password_hash = $3,
          must_change_password = $4,
          password_changed_at = now(),
          failed_login_count = 0,
          locked_until = NULL,
          token_version = token_version + 1,
          keep_session_id = NULL,
          updated_at = now()
      WHERE id = $1 AND company_id = $2
      RETURNING id
      `,
      [userId, companyId, hash, mustChange],
    );

    if (!result.rows[0]) return { ok: false, reason: "not_found" };

    await PermissionCacheService.invalidateCompany(companyId);
    await SessionStateService.forget([userId]);

    return { ok: true, id: userId };
  }

  /**
   * UNLOCK a login locked by failed sign-ins (password unchanged).
   */
  static async unlock(companyId: string, userId: string): Promise<UserWriteResult> {
    await ensureUserColumns();
    const result = await runQuery<{ id: string }>(
      `UPDATE users SET failed_login_count = 0, locked_until = NULL, updated_at = now()
        WHERE id = $1 AND company_id = $2 RETURNING id`,
      [userId, companyId],
    );
    return result.rows[0] ? { ok: true, id: userId } : { ok: false, reason: "not_found" };
  }

  /**
   * BLOCK / ALLOW SIGN-IN
   */
  static async setStatus(
    companyId: string,
    actor: UserActor,
    userId: string,
    status: "active" | "inactive",
  ): Promise<UserWriteResult> {
    await ensureUserColumns();

    const result = await withTransaction<UserWriteResult>(async (client) => {
      const current = await client.query<{ status: string; is_admin: boolean }>(
        `
        SELECT u.status, ${companyAdminSql("u")} AS is_admin
        FROM users u
        WHERE u.id = $1 AND u.company_id = $2
        FOR UPDATE
        `,
        [userId, companyId],
      );

      const row = current.rows[0];

      if (!row) return { ok: false, reason: "not_found" };
      if (row.status === status) return { ok: true, id: userId };

      if (status === "inactive") {
        if (userId === actor.userId) return { ok: false, reason: "self_disable" };
        if (row.is_admin && !actor.isAdmin) return { ok: false, reason: "admin_only" };
        if (row.is_admin && (await otherActiveAdmins(client, companyId, userId)) === 0) {
          return { ok: false, reason: "last_admin" };
        }
      }

      await client.query(
        `
        UPDATE users
        SET status = $3,
            token_version = token_version + CASE WHEN $3 = 'inactive' THEN 1 ELSE 0 END,
            keep_session_id = CASE WHEN $3 = 'inactive' THEN NULL ELSE keep_session_id END,
            updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [userId, companyId, status],
      );

      return { ok: true, id: userId };
    });

    if (result.ok) {
      await PermissionCacheService.invalidateCompany(companyId);
      await SessionStateService.forget([userId]);
    }

    return result;
  }

  /**
   * CHANGE OWN PASSWORD (My Profile). Signs the login out of every other session; the session
   * that made the change (sessionId) stays signed in.
   */
  static async changeOwnPassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    sessionId: string | null = null,
  ): Promise<UserWriteResult> {
    await ensureUserColumns();

    const current = await runQuery<{ password_hash: string; company_id: string | null; email: string; name: string }>(
      `SELECT password_hash, company_id, email, name FROM users WHERE id = $1 AND status = 'active'`,
      [userId],
    );

    const row = current.rows[0];

    if (!row) return { ok: false, reason: "not_found" };

    if (!(await bcrypt.compare(currentPassword, row.password_hash))) {
      return { ok: false, reason: "wrong_password" };
    }

    if (await bcrypt.compare(newPassword, row.password_hash)) {
      return { ok: false, reason: "same_password" };
    }

    const problem = await PasswordPolicyService.validate(row.company_id, newPassword, row);
    if (problem) return { ok: false, reason: "password_policy", message: problem };

    const hash = await bcrypt.hash(newPassword, 10);

    await runQuery(
      `
      UPDATE users
      SET password_hash = $2,
          must_change_password = false,
          password_changed_at = now(),
          token_version = token_version + 1,
          keep_session_id = $3,
          updated_at = now()
      WHERE id = $1
      `,
      [userId, hash, sessionId],
    );

    await SessionStateService.forget([userId]);

    return { ok: true, id: userId };
  }

  /** When the password expires under the company's Password Settings (null = never). */
  static async passwordExpiresAt(userId: string): Promise<string | null> {
    await ensureUserColumns();
    const { rows } = await runQuery<{ company_id: string | null; changed: string | null }>(
      `SELECT company_id, COALESCE(password_changed_at, created_at) AS changed FROM users WHERE id = $1`,
      [userId],
    );
    const r = rows[0];
    if (!r) return null;
    const policy = await PasswordPolicyService.get(r.company_id);
    return PasswordPolicyService.expiresAt(policy, r.changed ? new Date(r.changed) : null)?.toISOString() ?? null;
  }

  /**
   * Does this person have to change their password?
   */
  static async mustChangePassword(userId: string): Promise<boolean> {
    await ensureUserColumns();

    const result = await runQuery<{ must: boolean }>(
      `SELECT must_change_password AS must FROM users WHERE id = $1`,
      [userId],
    );

    return Boolean(result.rows[0]?.must);
  }

  /**
   * Record a successful sign-in.
   */
  static async markSignedIn(userId: string): Promise<void> {
    try {
      await ensureUserColumns();
      await runQuery(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);
    } catch (err) {
      console.warn("[users] could not record sign-in time:", err);
    }
  }

  /**
   * When an employee is removed: keep the login (history), unlink and block it.
   */
  static async detachEmployee(client: PoolClient, companyId: string, employeeId: string): Promise<void> {
    // Company admins keep signing in (so the company never loses its last admin);
    // everyone else is blocked and signed out.
    await client.query(
      `
      UPDATE users u
      SET employee_id = NULL,
          status = CASE WHEN ${companyAdminSql("u")} THEN u.status ELSE 'inactive' END,
          token_version = u.token_version + 1,
          updated_at = now()
      WHERE u.company_id = $1 AND u.employee_id = $2
      `,
      [companyId, employeeId],
    );
  }
}
