// app/api/hr/leaves/_shared.ts

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { LeaveError } from "@/lib/services/hr/leave-error";

export function leaveErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }

  if (err instanceof LeaveError) {
    return NextResponse.json(
      err.attendanceClash
        ? { error: err.message, code: "attendance_clash", attendance: err.attendanceClash }
        : { error: err.message },
      { status: err.status },
    );
  }

  console.error("[HR LEAVE]", err);

  return NextResponse.json({ error: fallback }, { status: 500 });
}
