// app/api/hr/payroll/summary/route.ts — GET ?tax_year=2026-27: the Payroll dashboard figures.

import { taxYearOf } from "@/lib/hr/payroll/paye";
import { PayrollSummaryService } from "@/lib/services/hr/payroll/payroll-summary.service";

import { ok, withPayroll } from "../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not load the payroll figures", async (req, _c: unknown, auth) => {
  const asked = new URL(req.url).searchParams.get("tax_year") ?? "";
  const taxYear = /^\d{4}-\d{2}$/.test(asked) ? asked : taxYearOf(new Date().toISOString().slice(0, 10));
  return ok(await PayrollSummaryService.get(auth, taxYear));
});
