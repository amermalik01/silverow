// app/api/hr/employees/dashboard/route.ts
// Figures for the HR dashboard (employees.view; company super admins always pass).

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeDashboardService } from "@/lib/services/hr/employee-dashboard.service";

export const GET = withPermission("employees.view", async (_req, _context: unknown, auth) => {
  try {
    const data = await EmployeeDashboardService.get(auth.companyId);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[HR DASHBOARD]", err);
    return NextResponse.json({ error: "Could not load the HR dashboard" }, { status: 500 });
  }
});
