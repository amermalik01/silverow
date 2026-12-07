// lib/auth/authorize.ts

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { PermissionService } from "@/lib/services/auth/permission.service";
import type { PermissionCode, PermissionScope } from "@/types/rbac";

export type AccessRule = PermissionCode | "admin" | "signed-in";

export interface AuthContext {
  userId: string;
  companyId: string;
  scope: PermissionScope;
  isAdmin: boolean;
}

export type AuthorizeResult =
  | { ok: true; ctx: AuthContext }
  | { ok: false; response: NextResponse };

function deny(status: 401 | 403, error: string): AuthorizeResult {
  return { ok: false, response: NextResponse.json({ error }, { status }) };
}

export async function authorize(rule: AccessRule): Promise<AuthorizeResult> {
  const session = await getServerSession(authOptions);

  const userId = session?.user?.id;
  const companyId = session?.user?.company_id;

  if (!userId || !companyId) {
    return deny(401, "Unauthorized");
  }

  const access = await PermissionService.getUserAccess(userId, companyId);

  if (!access) {
    return deny(401, "Unauthorized");
  }

  if (access.isAdmin || rule === "signed-in") {
    return {
      ok: true,
      ctx: { userId, companyId, scope: "company", isAdmin: access.isAdmin },
    };
  }

  if (rule === "admin") {
    return deny(403, "Only a company admin can do this");
  }

  const scope = access.permissions.get(rule);

  if (!scope) {
    return deny(403, "You do not have permission to do this");
  }

  return { ok: true, ctx: { userId, companyId, scope, isAdmin: false } };
}

export async function guard(rule: AccessRule): Promise<NextResponse | null> {
  const result = await authorize(rule);

  return result.ok ? null : result.response;
}

export function withPermission<C>(
  rule: AccessRule,
  handler: (req: Request, context: C, auth: AuthContext) => Promise<Response>,
) {
  return async (req: Request, context: C): Promise<Response> => {
    const result = await authorize(rule);

    if (!result.ok) return result.response;

    return handler(req, context, result.ctx);
  };
}

export async function can(permission: PermissionCode): Promise<boolean> {
  const result = await authorize(permission);

  return result.ok;
}
