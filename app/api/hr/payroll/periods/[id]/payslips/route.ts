// app/api/hr/payroll/periods/[id]/payslips/route.ts
// POST { action: "generate" } → release payslips to the Employee Portal · { action: "email", ids? } → email the PDFs (post)

import { z } from "zod";

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";
import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";

import { idOf, ok, readBody, withPayroll, type IdContext } from "../../../_shared";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate") }),
  z.object({ action: z.literal("email"), ids: z.array(z.string().uuid()).max(2000).optional() }),
]);

export const maxDuration = 300;

export const POST = withPayroll("hr_payroll.post", "Could not process the payslips", async (req, context: IdContext, auth) => {
  const id = await idOf(context);
  const body = schema.parse(await readBody(req));
  if (body.action === "generate") return ok({ period: await PayrollPeriodService.generatePayslips(auth, id) });
  return ok(await PayslipService.email(auth, id, body.ids ?? null));
});
