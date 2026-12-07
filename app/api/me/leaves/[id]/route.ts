// app/api/me/leaves/[id]/route.ts
// Change one of my own requests while it is still waiting for approval.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { LeaveService } from "@/lib/services/hr/leave.service";
import { leaveRequestSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../../../hr/leaves/_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown leave request");

export const GET = withSelf(async (_req, context: Context, self) => {
  try {
    const id = idSchema.parse((await context.params).id);

    return NextResponse.json({ data: await LeaveService.find(self, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load the leave request");
  }
});

export const PUT = withSelf(async (req, context: Context, self) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = leaveRequestSchema.parse(await req.json());

    await LeaveService.update(self, id, input);

    return NextResponse.json({ data: await LeaveService.find(self, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not update the leave request");
  }
});
