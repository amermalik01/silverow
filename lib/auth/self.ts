// lib/auth/self.ts
// Self-service ("My Profile") access: any signed-in person, limited to their own employee record.
// No role permission is needed, so everyone can check in and ask for leave.

import { authorize, type AuthContext } from "@/lib/auth/authorize";

/** The signed-in person, narrowed to their own records (even for admins). */
export interface SelfContext extends AuthContext {
  scope: "own";
  isAdmin: false;
  /** Whether the person is a company admin; for display only, never for access. */
  isCompanyAdmin: boolean;
}

export async function authorizeSelf(): Promise<{ ok: true; ctx: SelfContext } | { ok: false; response: Response }> {
  const result = await authorize("signed-in");

  if (!result.ok) return result;

  return {
    ok: true,
    ctx: {
      userId: result.ctx.userId,
      companyId: result.ctx.companyId,
      scope: "own",
      isAdmin: false,
      isCompanyAdmin: result.ctx.isAdmin,
    },
  };
}

export function withSelf<C>(handler: (req: Request, context: C, self: SelfContext) => Promise<Response>) {
  return async (req: Request, context: C): Promise<Response> => {
    const result = await authorizeSelf();

    if (!result.ok) return result.response;

    return handler(req, context, result.ctx);
  };
}
