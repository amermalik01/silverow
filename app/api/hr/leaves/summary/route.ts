// app/api/hr/leaves/summary/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveService } from "@/lib/services/hr/leave.service";

import { leaveErrorResponse } from "../_shared";

const yearSchema = z.coerce.number().int().min(2000).max(2100);

export const GET = withPermission("hr_leave.view", async (req, _context: unknown, auth) => {
  try {
    const raw = new URL(req.url).searchParams.get("year");
    const year = raw ? yearSchema.parse(raw) : new Date().getFullYear();

    return NextResponse.json({ data: await LeaveService.summary(auth, year) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load the leave summary");
  }
});
