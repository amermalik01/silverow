// app/api/me/attendance/day/route.ts
// One of my own days: times, any leave, and my latest change request for it.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { AttendanceRequestService } from "@/lib/services/hr/attendance-request.service";

import { attendanceErrorResponse } from "../../../hr/attendance/_shared";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const date = dateSchema.parse(new URL(req.url).searchParams.get("date") ?? "");

    return NextResponse.json({ data: await AttendanceRequestService.myDay(self, date) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load that day");
  }
});
