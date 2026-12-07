// app/api/hr/leaves/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveService } from "@/lib/services/hr/leave.service";
import { leaveFilterSchema, leaveRequestSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "./_shared";

export const GET = withPermission("hr_leave.view", async (req, _context: unknown, auth) => {
  try {
    const params = Object.fromEntries(
      [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
    );
    const filter = leaveFilterSchema.parse(params);

    return NextResponse.json({ data: await LeaveService.list(auth, filter) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load leave requests");
  }
});

export const POST = withPermission("hr_leave.create", async (req, _context: unknown, auth) => {
  try {
    const input = leaveRequestSchema.parse(await req.json());
    const id = await LeaveService.create(auth, input);

    return NextResponse.json({ data: await LeaveService.find(auth, id) }, { status: 201 });
  } catch (err) {
    return leaveErrorResponse(err, "Could not save the leave request");
  }
});
