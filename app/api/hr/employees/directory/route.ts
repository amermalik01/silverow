// app/api/hr/employees/directory/route.ts
// GET: the Employees page table, filtered, sorted and paged, within the user's HR scope.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeDirectoryService } from "@/lib/services/hr/employee-directory.service";

const querySchema = z.object({
  search: z.string().trim().max(100).default(""),
  departmentId: z.union([z.string().uuid(), z.literal("")]).default(""),
  status: z.enum(["active", "inactive", "terminated", "on_leave", ""]).default(""),
  city: z.string().trim().max(100).default(""),
  jobStatus: z.string().trim().max(50).default(""),
  sort: z.enum(["code", "name", "start_date"]).default("code"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(10),
});

export const GET = withPermission("employees.view", async (req, _context: unknown, auth) => {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  }

  try {
    return NextResponse.json({ data: await EmployeeDirectoryService.list(auth, parsed.data) });
  } catch (err) {
    console.error("Employee directory failed", err);
    return NextResponse.json({ error: "Could not load employees" }, { status: 500 });
  }
});
