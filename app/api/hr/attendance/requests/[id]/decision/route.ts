// app/api/hr/attendance/requests/[id]/decision/route.ts
// Approve (writes the day to attendance) or reject a change request.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { AttendanceRequestService } from "@/lib/services/hr/attendance-request.service";
import { attendanceRequestDecisionSchema } from "@/lib/validations/hr/attendance.schema";

import { attendanceErrorResponse } from "../../../_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withPermission("hr_attendance.approve", async (req, context: Context, auth) => {
  try {
    const id = z.guid("Unknown change request").parse((await context.params).id);
    const input = attendanceRequestDecisionSchema.parse(await req.json());

    const result = await AttendanceRequestService.decide(auth, id, input);

    return NextResponse.json({
      data: { request: await AttendanceRequestService.find(auth, id), record: result.record },
    });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not save the decision");
  }
});
