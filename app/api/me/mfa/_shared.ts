// app/api/me/mfa/_shared.ts

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { authorize, type AuthContext } from "@/lib/auth/authorize";
import { rateLimit } from "@/lib/auth/rate-limit";
import { MfaError } from "@/lib/services/auth/mfa.service";

/** The signed-in person's own two-factor settings; code checks are rate-limited per login. */
export function withMe(fallback: string, handler: (req: Request, auth: AuthContext) => Promise<Response>, limited = false) {
  return async (req: Request): Promise<Response> => {
    const auth = await authorize("signed-in");
    if (!auth.ok) return auth.response;
    if (limited && !(await rateLimit(`mfa:me:${auth.ctx.userId}`, 10, 15 * 60))) {
      return NextResponse.json({ error: "Too many attempts. Wait a few minutes and try again." }, { status: 429 });
    }
    try {
      return await handler(req, auth.ctx);
    } catch (err) {
      if (err instanceof ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
      if (err instanceof MfaError) return NextResponse.json({ error: err.message }, { status: err.status });
      console.error("[MFA]", err);
      return NextResponse.json({ error: fallback }, { status: 500 });
    }
  };
}

export const ok = (data: unknown) => NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
