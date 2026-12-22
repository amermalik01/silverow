// lib/services/fixed-assets/fa-api.ts
//
// Shared route helper for the Fixed Assets APIs: role permission check → actor, JSON body,
// and one error mapping (FixedAssetError → its status, ZodError → 400 with details).
// Every route names the permission it needs (see fa-permissions.ts); company admins pass all.

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { ZodError } from "zod";

import { authOptions } from "@/lib/auth";
import { authorize } from "@/lib/auth/authorize";
import { FixedAssetError, type FaActor } from "./fa-common";
import { ensureFaPermissions, FA_PERMISSIONS, type FaAction } from "./fa-permissions";

const NO_STORE = { "Cache-Control": "private, no-store, no-cache, must-revalidate" };

/** A Fixed Assets permission, or "admin" for Setup › Fixed Assets changes. */
export type FaRule = FaAction | "admin";

type Handler<P> = (args: {
  request: NextRequest;
  actor: FaActor;
  params: P;
  /** Checks a further permission inside the handler (e.g. Post when a draft is posted straight away). */
  require: (action: FaAction) => Promise<void>;
  /** True when the user has the permission (company admins always). */
  can: (action: FaAction) => Promise<boolean>;
}) => Promise<unknown>;

const ruleCode = (rule: FaRule) => (rule === "admin" ? "admin" : FA_PERMISSIONS[rule]);

const DENIED: Record<FaRule, string> = {
  view: "You don't have permission to view fixed assets.",
  create: "You don't have permission to add fixed assets or their transactions.",
  edit: "You don't have permission to change fixed assets.",
  delete: "You don't have permission to delete or cancel fixed asset records.",
  post: "You don't have permission to post fixed asset transactions to the G/L.",
  admin: "Only a company admin can change the Fixed Assets setup.",
};

/**
 * Wraps a route handler:
 *   export const GET = faRoute("view", "Load assets", async ({ request, actor, params }) => ...)
 * For dynamic segments pass the params type: faRoute<{ id: string }>(...).
 */
export function faRoute<P extends Record<string, string> = Record<string, string>>(
  rule: FaRule,
  label: string,
  handler: Handler<P>,
  opts: { status?: number } = {},
) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<NextResponse> => {
    try {
      await ensureFaPermissions();
      const access = await authorize(ruleCode(rule));
      if (!access.ok) {
        return access.response.status === 403 ? NextResponse.json({ error: DENIED[rule] }, { status: 403 }) : access.response;
      }

      const session = await getServerSession(authOptions);
      const actor: FaActor = {
        companyId: access.ctx.companyId,
        userId: access.ctx.userId,
        userName: session?.user?.name ?? session?.user?.email ?? null,
      };

      const can = async (action: FaAction) => access.ctx.isAdmin || (await authorize(FA_PERMISSIONS[action])).ok;
      const require = async (action: FaAction) => {
        if (!(await can(action))) throw new FixedAssetError(DENIED[action], 403);
      };

      const params = ((await context?.params) ?? {}) as P;
      const result = await handler({ request, actor, params, require, can });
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
