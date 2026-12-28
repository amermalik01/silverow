// app/api/hr/payroll/settings/route.ts — PUT: pay frequency, references and the journal's G/L accounts.

import { PayrollSettingsService } from "@/lib/services/hr/payroll/payroll-settings.service";
import { payrollSettingsSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll } from "../_shared";

export const PUT = withPayroll("hr_payroll.edit", "Could not save the payroll settings", async (req, _c: unknown, auth) => {
  await PayrollSettingsService.updateSettings(auth.companyId, auth.userId, payrollSettingsSchema.parse(await req.json()));
  return ok(await PayrollSettingsService.options(auth.companyId));
});
