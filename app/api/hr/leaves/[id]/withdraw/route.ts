// app/api/hr/leaves/[id]/withdraw/route.ts
// Takes back a request that hasn't been decided yet. Nothing is deleted: it stays as cancelled.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveService } from "@/lib/services/hr/leave.service";

import { leaveErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withPermission("hr_leave.edit", async (_req, context: Context, auth) => {
  try {
    const id = z.guid("Unknown leave request").parse((await context.params).id);

    await LeaveService.withdraw(auth, id);

    return NextResponse.json({ data: await LeaveService.find(auth, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not withdraw the leave request");
  }
});
