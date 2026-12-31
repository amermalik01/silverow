import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { ApprovalService } from "@/lib/services/approvals/approval.service";
import { approvalDecisionSchema } from "@/lib/validations/approvals.schema";

import { approvalErrorResponse } from "../../../../setup/approvals/_shared";

type Context = { params: Promise<{ id: string }> };

export const POST = withSelf(async (req, context: Context, self) => {
  try {
    const id = z.guid("Unknown approval request").parse((await context.params).id);
    const input = approvalDecisionSchema.parse(await req.json());
    return NextResponse.json({ data: await ApprovalService.decideMine(self, id, input) });
  } catch (err) {
    return approvalErrorResponse(err, "Could not save your decision");
  }
});
