// app/api/hr/payroll/periods/[id]/post/route.ts — POST: post the consolidated journal (approve)

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { idOf, ok, withPayroll, type IdContext } from "../../../_shared";

export const POST = withPayroll("hr_payroll.approve", "Could not post the payroll journal", async (_req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.post(auth, await idOf(context))),
);
