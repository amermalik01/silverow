// app/api/hr/attendance/settings/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceSettingsService } from "@/lib/services/hr/attendance-settings.service";
import { attendanceSettingsSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../_shared";

export const GET = withPermission("hr_attendance.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await AttendanceSettingsService.get(auth.companyId) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load attendance settings");
  }
});

export const PUT = withPermission("hr_attendance.edit", async (req, _context: unknown, auth) => {
  try {
    const input = attendanceSettingsSchema.parse(await req.json());

    return NextResponse.json({
      data: await AttendanceSettingsService.save(auth.companyId, auth.userId, input),
    });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not save attendance settings");
  }
});
