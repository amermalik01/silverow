// app/api/hr/payroll/_shared.ts

import { NextResponse } from "next/server";
import { z, ZodError } from "zod";

import { withPermission, type AuthContext } from "@/lib/auth/authorize";
import { PayrollError, ensureCompanyPayroll, ensurePayrollPermissions } from "@/lib/services/hr/payroll/payroll-common";
import type { PermissionCode } from "@/types/rbac";

export type IdContext = { params: Promise<{ id: string }> };

export function payrollErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }
  if (err instanceof PayrollError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const code = (err as { code?: string }).code;
  if (code === "23505") return NextResponse.json({ error: "A payroll period already starts on that date." }, { status: 409 });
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

const idSchema = z.string().uuid("Invalid id.");
export const idOf = async (context: IdContext) => idSchema.parse((await context.params).id);

export const readBody = async (req: Request): Promise<unknown> => req.json().catch(() => ({}));

export const ok = (data: unknown, status = 200) => NextResponse.json({ data }, { status });

/** A PDF file response (shown in the browser; ?download=1 saves it). */
export function pdfResponse(req: Request, file: { bytes: Uint8Array; filename: string }): Response {
  const download = new URL(req.url).searchParams.get("download") === "1";
  const name = file.filename.replace(/"/g, "");
  return new Response(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
