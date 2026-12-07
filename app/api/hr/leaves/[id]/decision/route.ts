// app/api/hr/leaves/[id]/decision/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveService } from "@/lib/services/hr/leave.service";
import { leaveDecisionSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withPermission("hr_leave.approve", async (req, context: Context, auth) => {
  try {
    const id = z.guid("Unknown leave request").parse((await context.params).id);
    const input = leaveDecisionSchema.parse(await req.json());

    await LeaveService.decide(auth, id, input);

    return NextResponse.json({ data: await LeaveService.find(auth, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not update the leave request");
  }
});
