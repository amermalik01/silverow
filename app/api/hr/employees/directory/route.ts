// app/api/hr/employees/directory/route.ts
// GET: the Employees page table, filtered, sorted and paged, within the user's HR scope.
// `columns` is the table's own column filters as JSON: { job_title: { value: "Engineer" }, ... }

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeDirectoryService } from "@/lib/services/hr/employee-directory.service";
import { EMPLOYEE_COLUMNS } from "@/types/hr/employee-directory";

const columnFilterSchema = z.object({
  value: z.string().trim().max(100).optional(),
  from: z.union([z.iso.date(), z.literal("")]).optional(),
  to: z.union([z.iso.date(), z.literal("")]).optional(),
});

const columnsSchema = z
  .string()
  .max(4000)
  .default("{}")
  .transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.addIssue({ code: "custom", message: "Not valid JSON" });
      return z.NEVER;
    }
  })
  .pipe(z.partialRecord(z.enum(EMPLOYEE_COLUMNS), columnFilterSchema));

const querySchema = z.object({
  search: z.string().trim().max(100).default(""),
  columns: columnsSchema,
  sort: z.enum(EMPLOYEE_COLUMNS).default("employee_code"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(20),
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
