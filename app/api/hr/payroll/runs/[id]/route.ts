// app/api/hr/payroll/runs/[id]/route.ts — GET a pay run with its payslips; PATCH pay date / notes; DELETE a draft.

import { PayRunService } from "@/lib/services/hr/payroll/pay-run.service";
import { payRunUpdateSchema, payrollIdSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll, type IdContext } from "../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the pay run", async (_req, { params }: IdContext, auth) =>
  ok(await PayRunService.get(auth, payrollIdSchema.parse((await params).id))),
);

export const PATCH = withPayroll("hr_payroll.edit", "Could not save the pay run", async (req, { params }: IdContext, auth) => {
  const id = payrollIdSchema.parse((await params).id);
  await PayRunService.update(auth, id, payRunUpdateSchema.parse(await req.json()));
  return ok(await PayRunService.get(auth, id));
});

export const DELETE = withPayroll("hr_payroll.delete", "Could not delete the pay run", async (_req, { params }: IdContext, auth) => {
  await PayRunService.remove(auth, payrollIdSchema.parse((await params).id));
  return ok({ deleted: true });
});
