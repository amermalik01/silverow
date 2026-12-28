// app/api/hr/payroll/elements/[id]/route.ts — GET / PUT / DELETE one pay element.

import { PayElementService } from "@/lib/services/hr/payroll/pay-element.service";
import { payElementSchema, payrollIdSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll, type IdContext } from "../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the pay element", async (_req, { params }: IdContext, auth) =>
  ok(await PayElementService.get(auth.companyId, payrollIdSchema.parse((await params).id))),
);

export const PUT = withPayroll("hr_payroll.edit", "Could not save the pay element", async (req, { params }: IdContext, auth) => {
  const id = payrollIdSchema.parse((await params).id);
  await PayElementService.save(auth.companyId, auth.userId, payElementSchema.parse(await req.json()), id);
  return ok(await PayElementService.get(auth.companyId, id));
});

export const DELETE = withPayroll("hr_payroll.delete", "Could not delete the pay element", async (_req, { params }: IdContext, auth) => {
  await PayElementService.remove(auth.companyId, payrollIdSchema.parse((await params).id));
  return ok({ deleted: true });
});
