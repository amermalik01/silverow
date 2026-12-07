// lib/services/hr/hr-scope.ts
// Shared by the HR services: who the signed-in user may see or act on
// (company / own department / only themselves) and a small transaction helper.

import type { PoolClient } from "pg";

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";

export type ActorScope =
  | { kind: "company"; employeeId: string | null }
  | { kind: "department"; employeeId: string | null; departmentId: string }
  | { kind: "own"; employeeId: string | null };

export type Condition = { sql: string; params: unknown[] };

export const EMPLOYEE_NAME = `COALESCE(NULLIF(e.display_name, ''), CONCAT_WS(' ', e.first_name, e.last_name))`;

export async function resolveScope(ctx: AuthContext): Promise<ActorScope> {
  const result = await runQuery<{ employee_id: string | null; department_id: string | null }>(
    `
    SELECT u.employee_id, e.department_id
    FROM users u
    LEFT JOIN employees e ON e.id = u.employee_id AND e.company_id = u.company_id
    WHERE u.id = $1 AND u.company_id = $2
    `,
    [ctx.userId, ctx.companyId],
  );

  const employeeId = result.rows[0]?.employee_id ?? null;
  const departmentId = result.rows[0]?.department_id ?? null;

  if (ctx.isAdmin || ctx.scope === "company") return { kind: "company", employeeId };

  if (ctx.scope === "department" && departmentId) {
    return { kind: "department", employeeId, departmentId };
  }

  return { kind: "own", employeeId };
}

/** SQL limiting employees (alias `e`) to what the actor may see or act on. */
export function scopeCondition(scope: ActorScope, nextIndex: number): Condition {
  if (scope.kind === "company") return { sql: "TRUE", params: [] };

  if (scope.kind === "department") {
    return { sql: `e.department_id = $${nextIndex}`, params: [scope.departmentId] };
  }

  return scope.employeeId
    ? { sql: `e.id = $${nextIndex}`, params: [scope.employeeId] }
    : { sql: "FALSE", params: [] };
}

export async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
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
