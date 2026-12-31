// lib/services/hr/leave-settings.service.ts

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import { DEFAULT_LEAVE_SETTINGS } from "@/lib/hr/leave-days";
import type { LeaveSettingsInput } from "@/lib/validations/leave.schema";
import type { LeaveSettings } from "@/types/hr/leave";

const SELECT_SETTINGS = `
  SELECT to_char(work_start, 'HH24:MI') AS work_start,
         to_char(work_end, 'HH24:MI') AS work_end,
         working_days
  FROM hr_leave_settings
  WHERE company_id = $1
`;

export class LeaveSettingsService {
  static async get(companyId: string, client?: PoolClient): Promise<LeaveSettings> {
    const result = client
      ? await client.query<LeaveSettings>(SELECT_SETTINGS, [companyId])
      : await runQuery<LeaveSettings>(SELECT_SETTINGS, [companyId]);

    const row = result.rows[0];

    return row ? { ...row, working_days: row.working_days.map(Number) } : DEFAULT_LEAVE_SETTINGS;
  }

  static async save(companyId: string, userId: string, input: LeaveSettingsInput): Promise<LeaveSettings> {
    await runQuery(
      `
      INSERT INTO hr_leave_settings (company_id, work_start, work_end, working_days, updated_by, updated_at)
      VALUES ($1, $2, $3, $4::smallint[], $5, now())
      ON CONFLICT (company_id) DO UPDATE
      SET work_start = EXCLUDED.work_start,
          work_end = EXCLUDED.work_end,
          working_days = EXCLUDED.working_days,
          updated_by = EXCLUDED.updated_by,
          updated_at = now()
      `,
      [companyId, input.work_start, input.work_end, [...input.working_days].sort((a, b) => a - b), userId],
    );

    return this.get(companyId);
  }
}
