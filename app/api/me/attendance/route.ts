// app/api/me/attendance/route.ts
// My own attendance: today's card and one month of days. Only a login is needed.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { clientIp } from "@/lib/hr/attendance-network";
import { AttendanceService } from "@/lib/services/hr/attendance.service";

import { attendanceErrorResponse } from "../../hr/attendance/_shared";

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month");

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const options = await AttendanceService.options(self, clientIp(req));
    // Staff see whether their own network is approved, not the company's whole list.
    options.settings = { ...options.settings, approved_networks: [] };
    const month = monthSchema.parse(new URL(req.url).searchParams.get("month") ?? options.today.slice(0, 7));

    return NextResponse.json({ data: { options, month: await AttendanceService.month(self, month) } });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not load your attendance");
  }
});
