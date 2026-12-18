// app/api/support/tickets/_shared.ts

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { SupportTicketError } from "@/lib/services/support/ticket.service";

export function ticketErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }

  if (err instanceof SupportTicketError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }

  console.error("[SUPPORT TICKETS]", err);

  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Query string as an object, leaving out empty values. */
export function searchParamsOf(req: Request): Record<string, string> {
  return Object.fromEntries(
    [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
  );
}
