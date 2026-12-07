// app/api/me/leaves/[id]/withdraw/route.ts
// Take back one of my own requests that hasn't been decided yet. Nothing is deleted: it stays as cancelled.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { LeaveService } from "@/lib/services/hr/leave.service";

import { leaveErrorResponse } from "../../../../hr/leaves/_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withSelf(async (_req, context: Context, self) => {
  try {
    const id = z.guid("Unknown leave request").parse((await context.params).id);

    await LeaveService.withdraw(self, id);

    return NextResponse.json({ data: await LeaveService.find(self, id) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not withdraw the leave request");
  }
});
