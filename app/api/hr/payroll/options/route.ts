// app/api/hr/payroll/options/route.ts — GET: settings, G/L accounts, tax years and pay elements.

import { PayrollSettingsService } from "@/lib/services/hr/payroll/payroll-settings.service";

import { ok, withPayroll } from "../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the payroll settings", async (_req, _c: unknown, auth) =>
  ok(await PayrollSettingsService.options(auth.companyId)),
);
