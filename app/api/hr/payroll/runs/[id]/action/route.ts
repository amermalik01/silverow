// app/api/hr/payroll/runs/[id]/action/route.ts
// POST { action }: calculate (edit) · approve / reopen (approve: posts / reverses the journal) · pay / unpay (post).

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { PayRunService } from "@/lib/services/hr/payroll/pay-run.service";
import { payRunActionSchema, payrollIdSchema } from "@/lib/validations/hr/payroll.schema";
import type { PermissionCode } from "@/types/rbac";

import { ok, payrollErrorResponse, withPayroll, type IdContext } from "../../../_shared";

const NEEDS: Record<string, PermissionCode> = {
  calculate: "hr_payroll.edit",
  approve: "hr_payroll.approve",
  reopen: "hr_payroll.approve",
  pay: "hr_payroll.post",
  unpay: "hr_payroll.post",
};

export const POST = withPayroll("hr_payroll.view", "Could not update the pay run", async (req, { params }: IdContext) => {
  const id = payrollIdSchema.parse((await params).id);
  const body = payRunActionSchema.parse(await req.json());
  const access = await authorize(NEEDS[body.action]);
  if (!access.ok) return access.response;
  const auth = access.ctx;
  try {
    if (body.action === "calculate") await PayRunService.calculate(auth, id);
    else if (body.action === "approve") await PayRunService.approve(auth, id);
    else if (body.action === "reopen") await PayRunService.reopen(auth, id);
    else if (body.action === "pay") await PayRunService.markPaid(auth, id, body.reference ?? null);
    else await PayRunService.undoPaid(auth, id);
  } catch (err) {
    return payrollErrorResponse(err, "Could not update the pay run");
  }
  return ok(await PayRunService.get(auth, id)) as NextResponse;
});
