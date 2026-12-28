// app/api/hr/payroll/settings/tax-years/route.ts — PUT: add or change the rates of a tax year.

import { PayrollSettingsService } from "@/lib/services/hr/payroll/payroll-settings.service";
import { taxYearSchema } from "@/lib/validations/hr/payroll.schema";

import { ok, withPayroll } from "../../_shared";

export const PUT = withPayroll("hr_payroll.edit", "Could not save the tax year rates", async (req, _c: unknown, auth) => {
  await PayrollSettingsService.saveTaxYear(auth.companyId, taxYearSchema.parse(await req.json()));
  return ok(await PayrollSettingsService.options(auth.companyId));
});
