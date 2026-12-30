// app/api/hr/payroll/periods/[id]/reverse/route.ts — POST: reverse the journal and open the period again (approve)

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { idOf, ok, withPayroll, type IdContext } from "../../../_shared";

export const POST = withPayroll("hr_payroll.approve", "Could not reverse the payroll journal", async (_req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.reverse(auth, await idOf(context))),
);
