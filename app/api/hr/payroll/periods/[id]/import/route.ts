// app/api/hr/payroll/periods/[id]/import/route.ts — POST { rows } from a payroll provider file (edit)

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { idOf, ok, readBody, withPayroll, type IdContext } from "../../../_shared";

export const POST = withPayroll("hr_payroll.edit", "Could not import the payroll figures", async (req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.importRows(auth, await idOf(context), await readBody(req))),
);
