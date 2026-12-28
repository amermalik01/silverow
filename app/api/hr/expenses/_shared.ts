// app/api/hr/expenses/_shared.ts

import { NextResponse } from "next/server";
import { ZodError, z } from "zod";

import { authorize, type AuthContext } from "@/lib/auth/authorize";
import { ExpenseError } from "@/lib/services/hr/expense-error";

export const claimIdSchema = z.guid("Unknown claim");

export function expenseErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }
  if (err instanceof ExpenseError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }

  console.error("[EXPENSES]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Query string as an object, without empty values. */
export function queryParams(req: Request): Record<string, string> {
  return Object.fromEntries([...new URL(req.url).searchParams.entries()].filter(([, value]) => value !== ""));
}

export function yearParam(req: Request): number {
  return z.coerce
    .number()
    .int()
    .min(2000)
    .max(2100)
    .catch(new Date().getFullYear())
    .parse(new URL(req.url).searchParams.get("year") ?? undefined);
}

/**
 * Changing a claim: "edit" covers any claim in scope; "create" alone covers the claims the person wrote
 * themselves, so the new-claim form can save a draft again and send it.
 */
export function withClaimChange<C>(
  handler: (req: Request, context: C, auth: AuthContext, ownDraftsOnly: boolean) => Promise<Response>,
) {
  return async (req: Request, context: C): Promise<Response> => {
    const edit = await authorize("employee_expenses.edit");
    if (edit.ok) return handler(req, context, edit.ctx, false);

    const create = await authorize("employee_expenses.create");
    if (create.ok) return handler(req, context, create.ctx, true);

    return create.response;
  };
}
