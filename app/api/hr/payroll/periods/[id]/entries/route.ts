// app/api/hr/payroll/periods/[id]/entries/route.ts
// POST { ids: employee ids } → add employees (create) · DELETE { ids: entry ids } → remove them (delete)

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { idOf, ok, readBody, withPayroll, type IdContext } from "../../../_shared";

export const POST = withPayroll("hr_payroll.create", "Could not add the employees", async (req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.addEmployees(auth, await idOf(context), await readBody(req))),
);

export const DELETE = withPayroll("hr_payroll.delete", "Could not remove the employees", async (req, context: IdContext, auth) =>
  ok(await PayrollPeriodService.removeEntries(auth, await idOf(context), await readBody(req))),
);
