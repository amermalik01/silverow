// app/api/hr/payroll/periods/[id]/route.ts — GET (view) · PUT dates and figures (edit) · DELETE an unposted period (delete)

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { idOf, ok, readBody, withPayroll, type IdContext } from "../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the payroll period", async (_req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.get(auth, await idOf(context))),
);

export const PUT = withPayroll("hr_payroll.edit", "Could not save the payroll figures", async (req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.save(auth, await idOf(context), await readBody(req))),
);

export const DELETE = withPayroll("hr_payroll.delete", "Could not delete the payroll period", async (_req, context: IdContext, auth) => {
  await PayrollPeriodService.remove(auth, await idOf(context));
  return ok({ deleted: true });
});
