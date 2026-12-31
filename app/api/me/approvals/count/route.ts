import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ApprovalService } from "@/lib/services/approvals/approval.service";

import { approvalErrorResponse } from "../../../setup/approvals/_shared";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: { count: await ApprovalService.pendingCount(self) } });
  } catch (err) {
    return approvalErrorResponse(err, "Could not load pending approvals count");
  }
});
