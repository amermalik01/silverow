import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ApprovalService } from "@/lib/services/approvals/approval.service";
import { approvalFilterSchema } from "@/lib/validations/approvals.schema";

import { approvalErrorResponse } from "../../setup/approvals/_shared";

export const GET = withSelf(async (req, _context: unknown, self) => {
  try {
    const params = Object.fromEntries(
      [...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""),
    );
    const filter = approvalFilterSchema.parse(params);
    return NextResponse.json({ data: await ApprovalService.listMine(self, filter) });
  } catch (err) {
    return approvalErrorResponse(err, "Could not load your approvals");
  }
});
