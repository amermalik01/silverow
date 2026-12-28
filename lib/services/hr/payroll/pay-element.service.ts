// lib/services/hr/payroll/pay-element.service.ts
// Pay elements (allowances, bonuses, overtime, deductions) and the ones given to each employee.

import { pool, runQuery } from "@/lib/db";
import type { EmployeePayElement, EmployeePayElementInput, PayElement, PayElementInput } from "@/types/hr/payroll";

import { PayrollError, ensureCompanyPayroll, num, numOrNull, type Db } from "./payroll-common";

const ELEMENT_SELECT = `
  SELECT pe.id::text AS id, pe.code, pe.name, pe.kind, pe.calculation, pe.default_amount, pe.taxable, pe.niable,
         pe.pensionable, pe.gl_account_id::text AS gl_account_id, ga.code AS gl_account_code, ga.name AS gl_account_name,
         pe.is_active, pe.sort_order, pe.description,
         (SELECT COUNT(DISTINCT epe.employee_id)::int FROM hr_employee_pay_elements epe
           WHERE epe.company_id = pe.company_id AND epe.pay_element_id = pe.id
             AND (epe.end_date IS NULL OR epe.end_date >= CURRENT_DATE)) AS employee_count
    FROM hr_pay_elements pe
    LEFT JOIN chart_of_accounts ga ON ga.id = pe.gl_account_id AND ga.company_id = pe.company_id`;

const toElement = (r: Record<string, unknown>): PayElement =>
  ({ ...r, default_amount: num(r.default_amount), sort_order: num(r.sort_order), employee_count: num(r.employee_count) }) as PayElement;

async function assertAccount(db: Db, companyId: string, accountId: string | null): Promise<void> {
  if (!accountId) return;
  const { rows } = await db.query(`SELECT 1 FROM chart_of_accounts WHERE id = $1 AND company_id = $2`, [accountId, companyId]);
  if (!rows.length) throw new PayrollError("The G/L account was not found.", 422);
}

export class PayElementService {
  static async list(companyId: string): Promise<PayElement[]> {
    await ensureCompanyPayroll(companyId);
    const { rows } = await runQuery(`${ELEMENT_SELECT} WHERE pe.company_id = $1 ORDER BY pe.kind, pe.sort_order, pe.name`, [companyId]);
    return rows.map(toElement);
  }

  static async get(companyId: string, id: string): Promise<PayElement> {
    const { rows } = await runQuery(`${ELEMENT_SELECT} WHERE pe.company_id = $1 AND pe.id = $2`, [companyId, id]);
    if (!rows.length) throw new PayrollError("This pay element was not found.", 404);
    return toElement(rows[0]);
  }

  static async save(companyId: string, userId: string, input: PayElementInput, id?: string): Promise<string> {
    await ensureCompanyPayroll(companyId);
    await assertAccount(pool, companyId, input.gl_account_id);
    const code = input.code.trim().toUpperCase();
    const values = [
      companyId,
      code,
      input.name.trim(),
      input.kind,
      input.calculation,
      input.default_amount,
      input.taxable,
      input.niable,
      input.pensionable,
      input.gl_account_id || null,
      input.is_active,
      input.sort_order,
      input.description?.trim() || null,
    ];
    try {
      if (id) {
        const { rows } = await runQuery<{ id: string }>(
          `UPDATE hr_pay_elements SET code = $2, name = $3, kind = $4, calculation = $5, default_amount = $6, taxable = $7,
                  niable = $8, pensionable = $9, gl_account_id = $10, is_active = $11, sort_order = $12, description = $13,
                  updated_at = now()
            WHERE company_id = $1 AND id = $14
            RETURNING id::text AS id`,
          [...values, id],
        );
        if (!rows.length) throw new PayrollError("This pay element was not found.", 404);
        return rows[0].id;
      }
      const { rows } = await runQuery<{ id: string }>(
        `INSERT INTO hr_pay_elements (company_id, code, name, kind, calculation, default_amount, taxable, niable, pensionable,
                                      gl_account_id, is_active, sort_order, description, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id::text AS id`,
        [...values, userId],
      );
      return rows[0].id;
    } catch (err) {
      if ((err as { code?: string }).code === "23505") throw new PayrollError(`The code ${code} is already used by another pay element.`, 409);
      throw err;
    }
  }

  static async remove(companyId: string, id: string): Promise<void> {
    const used = await runQuery(
      `SELECT EXISTS (SELECT 1 FROM hr_employee_pay_elements WHERE company_id = $1 AND pay_element_id = $2) AS given,
              EXISTS (SELECT 1 FROM hr_payslip_items WHERE company_id = $1 AND pay_element_id = $2) AS paid`,
      [companyId, id],
    );
    if (used.rows[0]?.given || used.rows[0]?.paid) {
      throw new PayrollError("This pay element is given to employees or on payslips: switch it off instead of deleting it.", 409);
    }
    const { rowCount } = await runQuery(`DELETE FROM hr_pay_elements WHERE company_id = $1 AND id = $2`, [companyId, id]);
    if (!rowCount) throw new PayrollError("This pay element was not found.", 404);
  }

  /* ---------------- An employee's elements ---------------- */

  static async forEmployee(db: Db, companyId: string, employeeId: string): Promise<EmployeePayElement[]> {
    const { rows } = await db.query(
      `SELECT epe.id::text AS id, epe.pay_element_id::text AS pay_element_id, pe.code, pe.name, pe.kind, pe.calculation,
              epe.amount, epe.quantity, to_char(epe.start_date, 'YYYY-MM-DD') AS start_date,
              to_char(epe.end_date, 'YYYY-MM-DD') AS end_date, epe.notes
         FROM hr_employee_pay_elements epe
         JOIN hr_pay_elements pe ON pe.id = epe.pay_element_id AND pe.company_id = epe.company_id
        WHERE epe.company_id = $1 AND epe.employee_id = $2
        ORDER BY pe.kind, pe.sort_order, pe.name, epe.start_date NULLS FIRST`,
      [companyId, employeeId],
    );
    return rows.map((r) => ({ ...r, amount: num(r.amount), quantity: numOrNull(r.quantity) }) as EmployeePayElement);
  }

  /** Replaces the employee's elements with the list given (kept by id, new ones added, missing ones removed). */
  static async saveForEmployee(db: Db, companyId: string, userId: string, employeeId: string, list: EmployeePayElementInput[]): Promise<void> {
    const elementIds = [...new Set(list.map((l) => l.pay_element_id))];
    if (elementIds.length) {
      const { rows } = await db.query(`SELECT id FROM hr_pay_elements WHERE company_id = $1 AND id = ANY($2::uuid[])`, [companyId, elementIds]);
      if (rows.length !== elementIds.length) throw new PayrollError("One of the pay elements was not found.", 422);
    }
    const keep = list.filter((l) => l.id).map((l) => l.id as string);
    await db.query(
      `DELETE FROM hr_employee_pay_elements WHERE company_id = $1 AND employee_id = $2 AND NOT (id = ANY($3::uuid[]))`,
      [companyId, employeeId, keep],
    );
    for (const l of list) {
      if (l.end_date && l.start_date && l.end_date < l.start_date) {
        throw new PayrollError("A pay element ends before it starts.", 422);
      }
      const values = [companyId, employeeId, l.pay_element_id, l.amount, l.quantity, l.start_date || null, l.end_date || null, l.notes?.trim() || null];
      if (l.id) {
        await db.query(
          `UPDATE hr_employee_pay_elements SET pay_element_id = $3, amount = $4, quantity = $5, start_date = $6, end_date = $7,
                  notes = $8, updated_at = now()
            WHERE company_id = $1 AND employee_id = $2 AND id = $9`,
          [...values, l.id],
        );
      } else {
        await db.query(
          `INSERT INTO hr_employee_pay_elements (company_id, employee_id, pay_element_id, amount, quantity, start_date, end_date, notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [...values, userId],
        );
      }
    }
  }
}
