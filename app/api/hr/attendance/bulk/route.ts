// app/api/hr/attendance/bulk/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceBulkSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../_shared";

export const POST = withPermission("hr_attendance.create", async (req, _context: unknown, auth) => {
  try {
    const input = attendanceBulkSchema.parse(await req.json());

    return NextResponse.json({ data: await AttendanceService.bulk(auth, input) }, { status: 201 });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not mark attendance");
  }
});
