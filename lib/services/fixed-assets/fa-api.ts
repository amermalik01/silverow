// lib/services/fixed-assets/fa-api.ts
//
// Shared route helper for the Fixed Assets APIs: session → actor, JSON body,
// and one error mapping (FixedAssetError → its status, ZodError → 400 with details).

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { ZodError } from "zod";

import { authOptions } from "@/lib/auth";
import { FixedAssetError, type FaActor } from "./fa-common";

const NO_STORE = { "Cache-Control": "private, no-store, no-cache, must-revalidate" };

type Handler<P> = (args: { request: NextRequest; actor: FaActor; params: P }) => Promise<unknown>;

/**
 * Wraps a route handler: export const GET = faRoute("Load assets", async ({ request, actor, params }) => ...).
 * For dynamic segments pass the params type: faRoute<{ id: string }>(...).
 */
export function faRoute<P extends Record<string, string> = Record<string, string>>(
  label: string,
  handler: Handler<P>,
  opts: { status?: number } = {},
) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<NextResponse> => {
    try {
      const session = await getServerSession(authOptions);
      const companyId = session?.user?.company_id;
      if (!companyId) return NextResponse.json({ error: "Unauthorized access." }, { status: 401 });
      const actor: FaActor = {
        companyId,
        userId: session?.user?.id ?? null,
        userName: session?.user?.name ?? session?.user?.email ?? null,
      };
      const params = ((await context?.params) ?? {}) as P;
      const result = await handler({ request, actor, params });
      return NextResponse.json(result ?? { ok: true }, { status: opts.status ?? 200, headers: NO_STORE });
    } catch (error: unknown) {
      return faError(label, error);
    }
  };
}

export function faError(label: string, error: unknown): NextResponse {
  if (error instanceof FixedAssetError) {
    const field = (error as FixedAssetError & { field?: string }).field;
    return NextResponse.json({ error: error.message, ...(field ? { field } : {}) }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid data.", details: error.issues }, { status: 400 });
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const pg = error as { code?: string; detail?: string };
  if (pg?.code === "23505") return NextResponse.json({ error: "This record already exists." }, { status: 409 });
  if (pg?.code === "23503") return NextResponse.json({ error: "This record is used elsewhere or points to a missing record." }, { status: 409 });
  console.error(`${label} API Error:`, error);
  return NextResponse.json({ error: `Failed to ${label.toLowerCase()}.` }, { status: 500 });
}

export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await request.json();
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new FixedAssetError("Invalid request body.", 400);
  return body as Record<string, unknown>;
}

export function searchParam(request: NextRequest, key: string): string | null {
  const v = request.nextUrl.searchParams.get(key);
  return v && v.trim() !== "" ? v.trim() : null;
}
