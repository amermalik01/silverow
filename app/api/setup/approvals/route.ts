import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { ApprovalService } from "@/lib/services/approvals/approval.service";
import { saveApprovalRulesSchema } from "@/lib/validations/approvals.schema";

import { approvalErrorResponse } from "./_shared";

export const GET = withPermission("hr_approvals.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await ApprovalService.getSetup(auth.companyId) });
  } catch (err) {
    return approvalErrorResponse(err, "Could not load approval rules");
  }
});

export const PUT = withPermission("hr_approvals.edit", async (req, _context: unknown, auth) => {
  try {
    const input = saveApprovalRulesSchema.parse(await req.json());
    return NextResponse.json({ data: await ApprovalService.saveRules(auth, input) });
  } catch (err) {
    return approvalErrorResponse(err, "Could not save approval rules");
  }
});
