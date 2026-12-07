// app/api/me/leaves/options/route.ts

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { LeaveService } from "@/lib/services/hr/leave.service";

import { leaveErrorResponse } from "../../../hr/leaves/_shared";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: await LeaveService.options(self) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load leave options");
  }
});
