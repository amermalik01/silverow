// app/api/hr/payroll/periods/route.ts
// GET ?frequency=monthly|weekly&date=YYYY-MM-DD → the period (or the defaults of a new one) · POST → start a period

import { z } from "zod";

import { PayrollPeriodService } from "@/lib/services/hr/payroll/payroll-period.service";

import { ok, readBody, withPayroll } from "../_shared";

const lookupSchema = z.object({
  frequency: z.enum(["monthly", "weekly"]).default("monthly"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => new Date().toISOString().slice(0, 10)),
});

export const GET = withPayroll("hr_payroll.view", "Could not load the payroll period", async (req, _c: unknown, auth) => {
  const q = new URL(req.url).searchParams;
  const { frequency, date } = lookupSchema.parse({ frequency: q.get("frequency") || undefined, date: q.get("date") || undefined });
  return ok(await PayrollPeriodService.lookup(auth, frequency, date));
});

export const POST = withPayroll("hr_payroll.create", "Could not start the payroll period", async (req, _c: unknown, auth) =>
  ok(await PayrollPeriodService.create(auth, await readBody(req)), 201),
);
