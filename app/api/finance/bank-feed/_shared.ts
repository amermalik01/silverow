// app/api/finance/bank-feed/_shared.ts

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { type FinanceAccess, type FinanceAction, financeGuard } from "@/lib/services/finance/finance-access";
import { BankFeedError, ensureCompanyBankFeed } from "@/lib/services/finance/bank-feed/bank-feed-common";

export type IdContext = { params: Promise<{ id: string }> };

export function bankFeedErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  }
  if (err instanceof BankFeedError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const code = (err as { code?: string }).code;
  if (code === "23505") return NextResponse.json({ error: "That already exists." }, { status: 409 });
  if (code === "23503") return NextResponse.json({ error: "It is still used elsewhere." }, { status: 409 });
  if (code === "42P01") {
    return NextResponse.json({ error: "Bank Feed is not set up yet: run scripts/sql/2026-12-29_bank_feed.sql." }, { status: 500 });
  }
  console.error("[BANK FEED]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Bank Feed permission (or the same Finance umbrella permission), the company's first-use setup, then the handler. */
export function withBankFeed<C>(
  action: FinanceAction | FinanceAction[],
  fallback: string,
  handler: (req: Request, context: C, access: FinanceAccess) => Promise<Response>,
) {
  return async (req: Request, context: C): Promise<Response> => {
    const access = await financeGuard((Array.isArray(action) ? action : [action]).map((a) => ["bank_feed", a] as const));
    if (access instanceof NextResponse) return access;
    try {
      await ensureCompanyBankFeed(access.companyId);
      return await handler(req, context, access);
    } catch (err) {
      return bankFeedErrorResponse(err, fallback);
    }
  };
}

export const queryParams = (req: Request): Record<string, string> =>
  Object.fromEntries([...new URL(req.url).searchParams.entries()].filter(([, v]) => v !== ""));

export const ok = (data: unknown, status = 200) => NextResponse.json({ data }, { status });

export const idOf = async (context: IdContext) => (await context.params).id;
