// app/api/me/leaves/summary/route.ts
// My own leave balances for the year.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { LeaveService } from "@/lib/services/hr/leave.service";

import { leaveErrorResponse } from "../../../hr/leaves/_shared";

const yearSchema = z.coerce.number().int().min(2000).max(2100);

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const raw = new URL(req.url).searchParams.get("year");
    const year = raw ? yearSchema.parse(raw) : new Date().getFullYear();

    return NextResponse.json({ data: await LeaveService.summary(self, year) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load your leave balance");
  }
});
