// app/api/hr/leave-types/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveTypeService } from "@/lib/services/hr/leave-type.service";
import { leaveTypeSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../leaves/_shared";

export const GET = withPermission("hr_leave.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await LeaveTypeService.list(auth.companyId) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load leave types");
  }
});

export const POST = withPermission("hr_leave.edit", async (req, _context: unknown, auth) => {
  try {
    await LeaveTypeService.create(auth.companyId, leaveTypeSchema.parse(await req.json()));

    return NextResponse.json({ data: await LeaveTypeService.list(auth.companyId) }, { status: 201 });
  } catch (err) {
    return leaveErrorResponse(err, "Could not save the leave type");
  }
});
