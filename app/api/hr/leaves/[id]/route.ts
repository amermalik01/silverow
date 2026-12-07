// app/api/hr/leaves/[id]/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveService } from "@/lib/services/hr/leave.service";
import { leaveRequestSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown leave request");

export const GET = withPermission("hr_leave.view", async (_req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);

    return NextResponse.json({ data: await LeaveService.find(auth, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not load the leave request");
  }
});

export const PUT = withPermission("hr_leave.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = leaveRequestSchema.parse(await req.json());

    await LeaveService.update(auth, id, input);

    return NextResponse.json({ data: await LeaveService.find(auth, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not update the leave request");
  }
});

