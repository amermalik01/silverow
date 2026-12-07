// app/api/hr/attendance/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceFilterSchema, attendanceSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse, queryParams } from "./_shared";

export const GET = withPermission("hr_attendance.view", async (req, _context: unknown, auth) => {
  try {
    const filter = attendanceFilterSchema.parse(queryParams(req));

    return NextResponse.json({ data: await AttendanceService.list(auth, filter) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load attendance");
  }
});

export const POST = withPermission("hr_attendance.create", async (req, _context: unknown, auth) => {
  try {
    const input = attendanceSchema.parse(await req.json());
    const id = await AttendanceService.create(auth, input);

    return NextResponse.json({ data: await AttendanceService.find(auth, id) }, { status: 201 });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not save attendance");
  }
});
