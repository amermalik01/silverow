// app/api/hr/payroll/settings/route.ts — Payroll Setup. GET (view) · PUT (edit).

import { PayrollSettingsService } from "@/lib/services/hr/payroll/payroll-settings.service";

import { ok, readBody, withPayroll } from "../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load Payroll Setup", async (_req, _c: unknown, auth) =>
  ok(await PayrollSettingsService.page(auth.companyId)),
);

export const PUT = withPayroll("hr_payroll.edit", "Could not save Payroll Setup", async (req, _c: unknown, auth) =>
  ok(await PayrollSettingsService.save(auth.companyId, auth.userId, await readBody(req))),
);
