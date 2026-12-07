// app/api/hr/leave-types/[id]/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { LeaveTypeService } from "@/lib/services/hr/leave-type.service";
import { leaveTypeSchema } from "@/lib/validations/leave.schema";

import { leaveErrorResponse } from "../../leaves/_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown leave type");

export const PUT = withPermission("hr_leave.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);

    await LeaveTypeService.update(auth.companyId, id, leaveTypeSchema.parse(await req.json()));

    return NextResponse.json({ data: await LeaveTypeService.list(auth.companyId) });
  } catch (err) {
    return leaveErrorResponse(err, "Could not update the leave type");
  }
});

