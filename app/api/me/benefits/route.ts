// app/api/me/benefits/route.ts
// GET: the benefits HR gave me. Read only, and only a login is needed. HR's benefit notes are not included.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { EmployeeBenefitService } from "@/lib/services/hr/employee-benefit.service";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: await EmployeeBenefitService.mine(self) });
  } catch (err) {
    console.error("[MY BENEFITS]", err);
    return NextResponse.json({ error: "Could not load your benefits" }, { status: 500 });
  }
});
