// app/api/hr/leaves/options/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveService } from "@/lib/services/hr/leave.service";

import { leaveErrorResponse } from "../_shared";

export const GET = withPermission("hr_leave.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await LeaveService.options(auth) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load leave options");
  }
});
