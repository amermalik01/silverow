// lib/services/hr/leave-type.service.ts

import { DatabaseError } from "pg";

import { runQuery } from "@/lib/db";
import type { LeaveTypeInput } from "@/lib/validations/leave.schema";
import type { LeaveType } from "@/types/hr/leave";

import { LeaveError } from "./leave-error";

function toCode(name: string): string {
  return (
    name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 20) || "LEAVE"
  );
}

function friendlyError(err: unknown): never {
  if (err instanceof DatabaseError && err.code === "23505") {
    throw new LeaveError("A leave type with this name already exists.", 409);
  }
  throw err;
}

export class LeaveTypeService {
  static async list(companyId: string): Promise<LeaveType[]> {
    const result = await runQuery<LeaveType>(
      `
      SELECT
        t.id, t.code, t.name, t.days_allowed, t.is_paid, t.status, t.color, t.description,
        EXISTS (SELECT 1 FROM hr_leave_requests r WHERE r.leave_type_id = t.id) AS in_use,
        upper(t.code) = 'ANNUAL' AS uses_entitlement
      FROM hr_leave_types t
      WHERE t.company_id = $1
      ORDER BY t.status, t.days_allowed DESC, t.name
      `,
      [companyId],
    );

    return result.rows;
  }

  static async create(companyId: string, input: LeaveTypeInput): Promise<void> {
    const base = toCode(input.name);

    // Match on the shortened prefix so numbered codes (BASE_2, …) are seen as taken too.
    const taken = await runQuery<{ code: string }>(
      `SELECT upper(code) AS code FROM hr_leave_types WHERE company_id = $1 AND upper(code) LIKE $2`,
      [companyId, `${base.slice(0, 17)}%`],
    );

    const codes = new Set(taken.rows.map((r) => r.code));
    let code = base;
    for (let n = 2; codes.has(code); n += 1) code = `${base.slice(0, 17)}_${n}`;

    try {
      await runQuery(
        `
        INSERT INTO hr_leave_types (company_id, code, name, days_allowed, is_paid, status, color, description)
        VALUES ($1, $2, $3, $4, $5, $6, $7, NULLIF($8, ''))
        `,
        [companyId, code, input.name, input.days_allowed, input.is_paid, input.status, input.color, input.description],
      );
    } catch (err) {
      friendlyError(err);
    }
  }

  static async update(companyId: string, id: string, input: LeaveTypeInput): Promise<void> {
    try {
      const result = await runQuery(
        `
        UPDATE hr_leave_types
        SET name = $3, days_allowed = $4, is_paid = $5, status = $6, color = $7,
            description = NULLIF($8, ''), updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [id, companyId, input.name, input.days_allowed, input.is_paid, input.status, input.color, input.description],
      );

      if (!result.rowCount) throw new LeaveError("This leave type no longer exists.", 404);
    } catch (err) {
      friendlyError(err);
    }
  }
}
