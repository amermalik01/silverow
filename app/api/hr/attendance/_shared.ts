// app/api/hr/attendance/_shared.ts

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { AttendanceError } from "@/lib/services/hr/attendance-error";

export function attendanceErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }

  if (err instanceof AttendanceError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }

  console.error("[HR ATTENDANCE]", err);

  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Query string as an object, dropping empty values. */
export function queryParams(req: Request): Record<string, string> {
  return Object.fromEntries(
    [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
  );
}
