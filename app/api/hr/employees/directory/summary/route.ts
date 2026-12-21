// app/api/hr/employees/directory/summary/route.ts
// GET: stats, filter choices and new joiners for the Employees page, within the user's HR scope.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeDirectoryService } from "@/lib/services/hr/employee-directory.service";

export const GET = withPermission("employees.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await EmployeeDirectoryService.summary(auth) });
  } catch (err) {
    console.error("Employee directory summary failed", err);
    return NextResponse.json({ error: "Could not load the employee summary" }, { status: 500 });
  }
});
