// app/api/me/attendance/requests/route.ts
// My requests to fix days on my attendance. Only a login is needed.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { AttendanceRequestService } from "@/lib/services/hr/attendance-request.service";
import {
  attendanceChangeRequestSchema,
  attendanceRequestFilterSchema,
} from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../../../hr/attendance/_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const params = Object.fromEntries(
      [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
    );

    return NextResponse.json({
      data: await AttendanceRequestService.list(self, attendanceRequestFilterSchema.parse(params)),
    });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load your change requests");
  }
});

export const POST = withSelf(async (req, _context: unknown, self) => {
  try {
    const input = attendanceChangeRequestSchema.parse(await req.json());
    const id = await AttendanceRequestService.create(self, input);

    return NextResponse.json({ data: await AttendanceRequestService.find(self, id) }, { status: 201 });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not send your change request");
  }
});
