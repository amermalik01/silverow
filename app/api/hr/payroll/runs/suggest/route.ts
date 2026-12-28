// app/api/hr/payroll/runs/suggest/route.ts — GET ?frequency=monthly: the next period to pay.

import { PayRunService } from "@/lib/services/hr/payroll/pay-run.service";

import { ok, withPayroll } from "../../_shared";

export const GET = withPayroll("hr_payroll.view", "Could not work out the next period", async (req, _c: unknown, auth) => {
  const frequency = new URL(req.url).searchParams.get("frequency") === "weekly" ? "weekly" : "monthly";
  return ok(await PayRunService.suggest(auth, frequency));
});
