// app/api/me/leaves/route.ts
// My own leave requests. Only a login is needed; everything is limited to the person's own employee record.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { LeaveService } from "@/lib/services/hr/leave.service";
import { leaveFilterSchema, leaveRequestSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../../hr/leaves/_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const params = Object.fromEntries(
      [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
    );
    const filter = leaveFilterSchema.parse(params);

    return NextResponse.json({ data: await LeaveService.list(self, filter) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load your leave requests");
  }
});

export const POST = withSelf(async (req, _context: unknown, self) => {
  try {
    const input = leaveRequestSchema.parse(await req.json());
    const id = await LeaveService.create(self, input);

    return NextResponse.json({ data: await LeaveService.find(self, id) }, { status: 201 });
  } catch (err) {
    return leaveErrorResponse(err, "Could not send your leave request");
  }
});
