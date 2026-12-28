// lib/services/hr/attendance-settings.service.ts

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@/lib/hr/attendance-time";
import type { AttendanceSettingsInput } from "@/lib/validations/hr/attendance.schema";
import type { AttendanceSettings } from "@/types/hr/attendance";

import { AttendanceError } from "./attendance-error";

const SELECT_SETTINGS = `
  SELECT late_after_minutes, time_zone, allow_self_check_in, approved_networks
  FROM hr_attendance_settings
  WHERE company_id = $1
`;

export class AttendanceSettingsService {
  static async get(companyId: string, client?: PoolClient): Promise<AttendanceSettings> {
    const result = client
      ? await client.query<AttendanceSettings>(SELECT_SETTINGS, [companyId])
      : await runQuery<AttendanceSettings>(SELECT_SETTINGS, [companyId]);

    return result.rows[0] ?? DEFAULT_ATTENDANCE_SETTINGS;
  }

  static async save(companyId: string, userId: string, input: AttendanceSettingsInput): Promise<AttendanceSettings> {
    const zone = await runQuery<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = $1) AS ok`,
      [input.time_zone],
    );

    if (!zone.rows[0]?.ok) throw new AttendanceError(`"${input.time_zone}" isn't a time zone we know.`, 400);

    await runQuery(
      `
      INSERT INTO hr_attendance_settings (
        company_id, late_after_minutes, time_zone, allow_self_check_in, approved_networks, updated_by, updated_at
      )
      VALUES ($1, $2, $3, $4, $5::jsonb, $6, now())
      ON CONFLICT (company_id) DO UPDATE
      SET late_after_minutes = EXCLUDED.late_after_minutes,
          time_zone = EXCLUDED.time_zone,
          allow_self_check_in = EXCLUDED.allow_self_check_in,
          approved_networks = EXCLUDED.approved_networks,
          updated_by = EXCLUDED.updated_by,
          updated_at = now()
      `,
      [
        companyId,
        input.late_after_minutes,
        input.time_zone,
        input.allow_self_check_in,
        JSON.stringify(input.approved_networks),
        userId,
      ],
    );

    return this.get(companyId);
  }
}
