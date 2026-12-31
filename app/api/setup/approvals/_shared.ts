import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { ApprovalError } from "@/lib/services/approvals/approval.error";

export function approvalErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }

  if (err instanceof ApprovalError) {
    return NextResponse.json(
      err.attendanceClash
        ? { error: err.message, code: "attendance_clash", attendance: err.attendanceClash }
        : { error: err.message },
      { status: err.status },
    );
  }

  console.error("[APPROVALS]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
