// app/api/finance/vat/_shared.ts
// VAT return routes: permission check, error mapping and HMRC fraud prevention details.

import { NextResponse, type NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { getToken } from "next-auth/jwt";
import { z, ZodError } from "zod";

import { authOptions } from "@/lib/auth";
import { authorize, type AuthContext } from "@/lib/auth/authorize";
import { HmrcError, type FraudContext } from "@/lib/services/finance/vat/hmrc-client";
import { VatReturnError } from "@/lib/services/finance/vat/vat-return.service";
import { VatReportError } from "@/lib/services/reports/vat-report.service";
import { ensureVatSchema } from "@/lib/services/finance/vat/vat-schema";
import type { HmrcClientInfo } from "@/types/finance/vat-return";

export type IdContext = { params: Promise<{ id: string }> };

export const ok = (data: unknown, status = 200) => NextResponse.json({ data }, { status, headers: { "Cache-Control": "private, no-store" } });

export function vatError(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? fallback }, { status: 400 });
  if (err instanceof VatReturnError || err instanceof VatReportError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof HmrcError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  if ((err as { code?: string }).code === "23505") return NextResponse.json({ error: "HMRC already has a return for this period." }, { status: 409 });
  console.error("[VAT RETURN]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** vat_return.view / vat_return.post (company admins pass). */
export function withVat<C>(rule: "vat_return.view" | "vat_return.post", fallback: string, handler: (req: NextRequest, context: C, auth: AuthContext) => Promise<Response>) {
  return async (req: NextRequest, context: C): Promise<Response> => {
    try {
      await ensureVatSchema();
      const access = await authorize(rule);
      if (!access.ok) {
        return access.response.status === 403
          ? NextResponse.json({ error: rule === "vat_return.post" ? "You don't have permission to submit VAT returns." : "You don't have permission to view VAT returns." }, { status: 403 })
          : access.response;
      }
      return await handler(req, context, access.ctx);
    } catch (err) {
      return vatError(err, fallback);
    }
  };
}

export const idOf = async (context: IdContext) => z.string().uuid("Invalid id.").parse((await context.params).id);

export const readBody = async (req: Request): Promise<Record<string, unknown>> => {
  const b = await req.json().catch(() => ({}));
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
};

const clientSchema = z.object({
  device_id: z.string().uuid(),
  user_agent: z.string().min(1).max(1000),
  timezone: z.string().regex(/^UTC[+-]\d{2}:\d{2}$/),
  screens: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    scaling_factor: z.number().positive(),
    colour_depth: z.number().int().positive(),
  }),
  window: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  collected_at: z.string().datetime(),
});

/** HMRC's fraud prevention details: the browser's (sent in `client`) and what the server saw. */
export async function fraudContext(req: NextRequest, auth: AuthContext, client: unknown): Promise<FraudContext> {
  const info = clientSchema.safeParse(client);
  if (!info.success) throw new VatReturnError("Your browser details for HMRC are missing. Reload the page and try again.", 422);
  const forwarded = req.headers.get("x-forwarded-for") ?? req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || null;
  const session = await getServerSession(authOptions);
  let mfa: FraudContext["mfa"] = null;
  if (session?.user?.mfa) {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    const iat = typeof token?.iat === "number" ? token.iat : null;
    mfa = { at: new Date(iat ? iat * 1000 : Date.now()).toISOString().replace(/\.\d{3}Z$/, "Z") };
  }
  return { client: info.data as HmrcClientInfo, clientIp: ip, clientPort: req.headers.get("x-forwarded-port"), userId: auth.userId, mfa };
}
