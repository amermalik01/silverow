import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { ApprovalService } from "@/lib/services/approvals/approval.service";

import { approvalErrorResponse } from "../../../setup/approvals/_shared";

type Context = { params: Promise<{ id: string }> };

export const GET = withSelf(async (_req, context: Context, self) => {
  try {
    const id = z.guid("Unknown approval request").parse((await context.params).id);
    return NextResponse.json({ data: await ApprovalService.findMine(self, id) });
  } catch (err) {
    return approvalErrorResponse(err, "Could not load approval details");
  }
});
