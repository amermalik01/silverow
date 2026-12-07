// app/api/me/attendance/requests/[id]/withdraw/route.ts
// Take back my own change request before HR decides. Kept as cancelled.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { AttendanceRequestService } from "@/lib/services/hr/attendance-request.service";

import { attendanceErrorResponse } from "../../../../../hr/attendance/_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withSelf(async (_req, context: Context, self) => {
  try {
    const id = z.guid("Unknown change request").parse((await context.params).id);

    await AttendanceRequestService.withdraw(self, id);

    return NextResponse.json({ data: await AttendanceRequestService.find(self, id) });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not withdraw the change request");
  }
});
