// app/api/hr/payroll/employees/route.ts — GET ?periodId=&search= → employees not yet in the period (view)

import { z } from "zod";

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { ok, withPayroll } from "../_shared";

const periodId = z.string().uuid().nullable();

export const GET = withPayroll("hr_payroll.view", "Could not load employees", async (req, _c: unknown, auth) => {
  const q = new URL(req.url).searchParams;
  return ok(await PayrollPeriodService.employeeOptions(auth, periodId.parse(q.get("periodId") || null), (q.get("search") ?? "").slice(0, 80)));
});
