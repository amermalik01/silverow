// lib/services/hr/employee-benefit.service.ts
// Benefits assigned to an employee and the notes on their Benefits tab.
// Callers check the employee is in the user's HR scope first (EmployeeDirectoryService.isVisible).

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import type { EmployeeBenefitData } from "@/lib/validations/hr/employee-benefit.schema";
import type { EmployeeBenefit, EmployeeBenefitNote, MyBenefits } from "@/types/hr/employee-profile";

const BENEFIT_COLUMNS = `
  b.id, b.benefit_type, b.name, b.details,
  b.company_contribution::float8 AS company_contribution, b.company_period,
  b.employee_contribution::float8 AS employee_contribution, b.employee_period,
  b.currency, to_char(b.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(b.end_date, 'YYYY-MM-DD') AS end_date, b.status,
  b.created_at, b.updated_at
`;

type Runner = Pick<PoolClient, "query">;

const benefitValues = (b: EmployeeBenefitData) => [
  b.benefit_type,
  b.name || null,
  JSON.stringify(b.details ?? {}),
  b.company_contribution,
  b.company_period,
  b.employee_contribution,
  b.employee_period,
  b.start_date,
  b.end_date || null,
  b.status,
];

export class EmployeeBenefitService {
  static async list(companyId: string, employeeId: string): Promise<EmployeeBenefit[]> {
    const result = await runQuery<EmployeeBenefit>(
      `
      SELECT ${BENEFIT_COLUMNS}
      FROM employee_benefits b
      WHERE b.company_id = $1 AND b.employee_id = $2 AND b.removed_at IS NULL
      ORDER BY b.start_date DESC, b.created_at DESC
      `,
      [companyId, employeeId],
    );
    return result.rows;
  }

  /** The signed-in person's own benefits; empty when their login has no employee record. */
  static async mine(self: { userId: string; companyId: string }): Promise<MyBenefits> {
    const result = await runQuery<{ employee_id: string | null; working_days: number; email: string | null }>(
      `
      SELECT u.employee_id, COALESCE(cardinality(s.working_days), 5) AS working_days, NULLIF(TRIM(c.email), '') AS email
      FROM users u
      JOIN companies c ON c.id = u.company_id
      LEFT JOIN hr_leave_settings s ON s.company_id = u.company_id
      WHERE u.id = $1 AND u.company_id = $2
      `,
      [self.userId, self.companyId],
    );
    const me = result.rows[0];

    return {
      benefits: me?.employee_id ? await this.list(self.companyId, me.employee_id) : [],
      working_days_per_week: me?.working_days ?? 5,
      contact_email: me?.email ?? null,
    };
  }

  /** Adds benefits; pass a transaction client to add them with a new employee. */
  static async addMany(
    runner: Runner | null,
    companyId: string,
    employeeId: string,
    userId: string | null,
    benefits: EmployeeBenefitData[],
  ): Promise<EmployeeBenefit[]> {
    const added: EmployeeBenefit[] = [];
    for (const b of benefits) {
      const sql = `
        WITH b AS (
          INSERT INTO employee_benefits (
            company_id, employee_id, benefit_type, name, details,
            company_contribution, company_period, employee_contribution, employee_period,
            start_date, end_date, status, created_by, updated_by
          )
          VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $13)
          RETURNING *
        )
        SELECT ${BENEFIT_COLUMNS} FROM b
      `;
      const params = [companyId, employeeId, ...benefitValues(b), userId];
      const result = runner
        ? await runner.query<EmployeeBenefit>(sql, params)
        : await runQuery<EmployeeBenefit>(sql, params);
      added.push(result.rows[0]);
    }
    return added;
  }

  static async update(
    companyId: string,
    employeeId: string,
    benefitId: string,
    userId: string,
    b: EmployeeBenefitData,
  ): Promise<EmployeeBenefit | null> {
    const result = await runQuery<EmployeeBenefit>(
      `
      WITH b AS (
        UPDATE employee_benefits SET
          benefit_type = $4, name = $5, details = $6::jsonb,
          company_contribution = $7, company_period = $8,
          employee_contribution = $9, employee_period = $10,
          start_date = $11, end_date = $12, status = $13,
          updated_by = $14, updated_at = now()
        WHERE company_id = $1 AND employee_id = $2 AND id = $3 AND removed_at IS NULL
        RETURNING *
      )
      SELECT ${BENEFIT_COLUMNS} FROM b
      `,
      [companyId, employeeId, benefitId, ...benefitValues(b), userId],
    );
    return result.rows[0] ?? null;
  }

  /** Takes the benefit off the employee. The row is kept (removed_at), nothing is deleted. */
  static async remove(companyId: string, employeeId: string, benefitId: string, userId: string): Promise<boolean> {
    const result = await runQuery(
      `
      UPDATE employee_benefits SET removed_at = now(), updated_by = $4, updated_at = now()
      WHERE company_id = $1 AND employee_id = $2 AND id = $3 AND removed_at IS NULL
      `,
      [companyId, employeeId, benefitId, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  static async listNotes(companyId: string, employeeId: string): Promise<EmployeeBenefitNote[]> {
    const result = await runQuery<EmployeeBenefitNote>(
      `
      SELECT n.id, n.body, COALESCE(NULLIF(u.name, ''), 'Someone') AS author_name, n.created_at
      FROM employee_benefit_notes n
      LEFT JOIN users u ON u.id = n.created_by
      WHERE n.company_id = $1 AND n.employee_id = $2
      ORDER BY n.created_at DESC
      LIMIT 100
      `,
      [companyId, employeeId],
    );
    return result.rows;
  }

  static async addNote(companyId: string, employeeId: string, userId: string, body: string): Promise<EmployeeBenefitNote> {
    const result = await runQuery<EmployeeBenefitNote>(
      `
      WITH n AS (
        INSERT INTO employee_benefit_notes (company_id, employee_id, body, created_by)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      )
      SELECT n.id, n.body, COALESCE(NULLIF(u.name, ''), 'Someone') AS author_name, n.created_at
      FROM n LEFT JOIN users u ON u.id = n.created_by
      `,
      [companyId, employeeId, body, userId],
    );
    return result.rows[0];
  }
}
