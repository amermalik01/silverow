import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function notificationErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }

  console.error("[NOTIFICATIONS]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
