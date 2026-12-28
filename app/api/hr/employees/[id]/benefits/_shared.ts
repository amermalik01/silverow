// app/api/hr/employees/[id]/benefits/_shared.ts
// Shared by the employee Benefits routes: which employee, and turning failures into replies.

import { NextResponse } from "next/server";
import { z, ZodError } from "zod";

import type { AuthContext } from "@/lib/auth/authorize";
import { EmployeeDirectoryService } from "@/lib/services/hr/employee-directory.service";

export type EmployeeContext = { params: Promise<{ id: string }> };

/** The employee's id when it is in the user's HR scope, otherwise a 404 reply. */
export async function visibleEmployee(
  params: Promise<{ id: string }>,
  auth: AuthContext,
): Promise<{ id: string } | { response: NextResponse }> {
  const parsed = z.guid().safeParse((await params).id);
  if (!parsed.success || !(await EmployeeDirectoryService.isVisible(auth, parsed.data))) {
    return { response: NextResponse.json({ error: "Employee not found" }, { status: 404 }) };
  }
  return { id: parsed.data };
}

export function benefitErrorResponse(err: unknown, fallback: string) {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }
  console.error(fallback, err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
