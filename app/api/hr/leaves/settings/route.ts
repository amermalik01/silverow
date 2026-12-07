// app/api/hr/leaves/settings/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveSettingsService } from "@/lib/services/hr/leave-settings.service";
import { leaveSettingsSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../_shared";

export const GET = withPermission("hr_leave.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await LeaveSettingsService.get(auth.companyId) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load working hours");
  }
});

export const PUT = withPermission("hr_leave.edit", async (req, _context: unknown, auth) => {
  try {
    const input = leaveSettingsSchema.parse(await req.json());

    return NextResponse.json({ data: await LeaveSettingsService.save(auth.companyId, auth.userId, input) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not save working hours");
  }
});
