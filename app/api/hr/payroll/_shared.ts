// app/api/hr/payroll/_shared.ts

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { withPermission, type AuthContext } from "@/lib/auth/authorize";
import { PayrollError, ensureCompanyPayroll, ensurePayrollPermissions } from "@/lib/services/hr/payroll/payroll-common";
import type { PermissionCode } from "@/types/rbac";

export type IdContext = { params: Promise<{ id: string }> };
export type PayslipContext = { params: Promise<{ id: string; payslipId: string }> };

export function payrollErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }
  if (err instanceof PayrollError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  // A database rule (e.g. the one-run-per-period index) as a readable message
  const code = (err as { code?: string }).code;
  if (code === "23505") return NextResponse.json({ error: "That already exists." }, { status: 409 });
  if (code === "23503") return NextResponse.json({ error: "It is still used elsewhere." }, { status: 409 });
  console.error("[PAYROLL]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Permission check, then the company's payroll setup (first use), then the handler; errors as JSON. */
export function withPayroll<C>(
  permission: PermissionCode,
  fallback: string,
  handler: (req: Request, context: C, auth: AuthContext) => Promise<Response>,
) {
  return withPermission<C>(permission, async (req, context, auth) => {
    try {
      await ensurePayrollPermissions();
      await ensureCompanyPayroll(auth.companyId);
      return await handler(req, context, auth);
    } catch (err) {
      return payrollErrorResponse(err, fallback);
    }
  });
}

export const queryParams = (req: Request): Record<string, string> =>
  Object.fromEntries([...new URL(req.url).searchParams.entries()].filter(([, v]) => v !== ""));

export const ok = (data: unknown, status = 200) => NextResponse.json({ data }, { status });
