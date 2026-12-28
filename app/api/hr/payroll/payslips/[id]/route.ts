// app/api/hr/payroll/payslips/[id]/route.ts — GET one payslip (HR scope).

import { PayslipService } from "@/lib/services/hr/payroll/payslip.service";
import { payrollIdSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll, type IdContext } from "../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the payslip", async (_req, { params }: IdContext, auth) =>
  ok(await PayslipService.get(auth, payrollIdSchema.parse((await params).id))),
);
