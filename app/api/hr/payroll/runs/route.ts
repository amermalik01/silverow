// app/api/hr/payroll/runs/route.ts — GET: pay runs table; POST: new pay run (adds and calculates the payslips).

import { NextResponse } from "next/server";

import { PAY_RUN_COLUMNS, PayRunService } from "@/lib/services/hr/payroll/pay-run.service";
import { payRunCreateSchema, tableQuerySchema } from "@/lib/validations/hr/payroll.schema";

import { ok, queryParams, withPayroll } from "../_shared";

const querySchema = tableQuerySchema(PAY_RUN_COLUMNS, "pay_date");

export const GET = withPayroll("hr_payroll.view", "Could not load the pay runs", async (req, _c: unknown, auth) => {
  const parsed = querySchema.safeParse(queryParams(req));
  if (!parsed.success) return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  return ok(await PayRunService.list(auth, parsed.data));
});

export const POST = withPayroll("hr_payroll.create", "Could not create the pay run", async (req, _c: unknown, auth) => {
  const id = await PayRunService.create(auth, payRunCreateSchema.parse(await req.json()));
  return ok(await PayRunService.get(auth, id), 201);
});
