// app/api/hr/payroll/elements/route.ts — GET: pay elements; POST: add one.

import { PayElementService } from "@/lib/services/hr/payroll/pay-element.service";
import { payElementSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll } from "../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the pay elements", async (_req, _c: unknown, auth) =>
  ok(await PayElementService.list(auth.companyId)),
);

export const POST = withPayroll("hr_payroll.create", "Could not add the pay element", async (req, _c: unknown, auth) => {
  const id = await PayElementService.save(auth.companyId, auth.userId, payElementSchema.parse(await req.json()));
  return ok(await PayElementService.get(auth.companyId, id), 201);
});
