// app/api/hr/attendance/[id]/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceUpdateSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown attendance record");

export const GET = withPermission("hr_attendance.view", async (_req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);

    return NextResponse.json({ data: await AttendanceService.find(auth, id) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load the attendance record");
  }
});

export const PUT = withPermission("hr_attendance.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = attendanceUpdateSchema.parse(await req.json());

    await AttendanceService.update(auth, id, input);

    return NextResponse.json({ data: await AttendanceService.find(auth, id) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not save the attendance record");
  }
});

