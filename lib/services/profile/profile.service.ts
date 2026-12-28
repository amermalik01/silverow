// lib/services/profile/profile.service.ts
// The signed-in person's own details for My Profile. They can change their personal, contact, address and
// emergency details; HR keeps the rest on the employee record.

import { runQuery } from "@/lib/db";
import type { SelfContext } from "@/lib/auth/self";
import { EMPLOYEE_NAME } from "@/lib/services/hr/hr-scope";
import { MY_EDITABLE_FIELDS } from "@/types/profile";
import type { MyDetails, MyDetailsUpdate, MyProfile, ProfileEmployee } from "@/types/profile";

export class ProfileService {
  static async me(self: SelfContext): Promise<MyProfile> {
    const user = await runQuery<{
      id: string;
      name: string | null;
      email: string;
      last_login_at: string | null;
      employee_id: string | null;
      company_name: string | null;
      roles: string[];
    }>(
      `
      SELECT u.id, u.name, u.email, u.last_login_at, u.employee_id, c.name AS company_name,
             ARRAY(
               SELECT r.name FROM user_roles ur
               INNER JOIN auth_roles r ON r.id = ur.role_id AND r.company_id = ur.company_id
               WHERE ur.user_id = u.id AND ur.company_id = u.company_id
               ORDER BY r.name
             ) AS roles
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
      WHERE u.id = $1 AND u.company_id = $2
      `,
      [self.userId, self.companyId],
    );

    const row = user.rows[0];

    let employee: ProfileEmployee | null = null;

    if (row?.employee_id) {
      const result = await runQuery<ProfileEmployee>(
        `
        SELECT e.id, e.employee_code, ${EMPLOYEE_NAME} AS name, e.job_title,
               g.name AS designation_name, d.name AS department_name,
               NULLIF(CONCAT_WS(' ', m.first_name, m.last_name), '') AS manager_name,
               to_char(e.hire_date, 'YYYY-MM-DD') AS hire_date, e.status,
               e.work_email, e.personal_email, e.phone, e.mobile, e.work_telephone,
               e.city, e.country, e.entitled_holidays::float8 AS entitled_holidays
        FROM employees e
        LEFT JOIN hr_departments d ON d.id = e.department_id
        LEFT JOIN hr_designations g ON g.id = e.designation_id
        LEFT JOIN employees m ON m.id = e.manager_id AND m.company_id = e.company_id
        WHERE e.id = $1 AND e.company_id = $2
        `,
        [row.employee_id, self.companyId],
      );

      employee = result.rows[0] ?? null;
    }

    return {
      user: {
        id: self.userId,
        name: row?.name ?? null,
        email: row?.email ?? "",
        last_login_at: row?.last_login_at ?? null,
      },
      company_name: row?.company_name ?? null,
      roles: row?.roles ?? [],
      is_company_admin: self.isCompanyAdmin,
      employee,
    };
  }

  /** My own record in full; null when the login isn't linked to an employee. */
  static async details(self: SelfContext): Promise<MyDetails | null> {
    const result = await runQuery<MyDetails>(
      `
      SELECT e.employee_code, e.first_name, e.last_name, e.national_insurance_no, e.photo_url,
             to_char(e.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
             ${MY_EDITABLE_FIELDS.map((f) => `e.${f}`).join(", ")},
             COALESCE(NULLIF(e.work_email, ''), e.email) AS work_email, e.work_telephone,
             COALESCE(NULLIF(e.job_title, ''), g.name) AS job_title, d.name AS department_name,
             NULLIF(CONCAT_WS(' ', m.first_name, m.last_name), '') AS manager_name,
             e.job_status, e.contract_type, to_char(e.hire_date, 'YYYY-MM-DD') AS hire_date, e.status,
             e.entitled_holidays::float8 AS entitled_holidays
      FROM users u
      INNER JOIN employees e ON e.id = u.employee_id AND e.company_id = u.company_id
      LEFT JOIN hr_departments d ON d.id = e.department_id
      LEFT JOIN hr_designations g ON g.id = e.designation_id
      LEFT JOIN employees m ON m.id = e.manager_id AND m.company_id = e.company_id
      WHERE u.id = $1 AND u.company_id = $2
      `,
      [self.userId, self.companyId],
    );
    return result.rows[0] ?? null;
  }

  /** Saves only the fields that were sent, and only on the person's own record. */
  static async updateDetails(self: SelfContext, change: MyDetailsUpdate): Promise<MyDetails | null> {
    // Column names come from the fixed list, never from the request.
    const fields = MY_EDITABLE_FIELDS.filter((f) => change[f] !== undefined);

    if (fields.length) {
      await runQuery(
        `
        UPDATE employees e SET ${fields.map((f, i) => `${f} = $${i + 3}`).join(", ")}, updated_by = $1, updated_at = now()
        FROM users u
        WHERE u.id = $1 AND u.company_id = $2 AND e.id = u.employee_id AND e.company_id = u.company_id
        `,
        [self.userId, self.companyId, ...fields.map((f) => change[f])],
      );
    }

    return this.details(self);
  }
}
