// app/api/setup/general/password-settings/route.ts
// Setup › Company › Password Settings: the company's password rules. Company admins only.

import { NextResponse } from "next/server";
import { z } from "zod";

import { authorize } from "@/lib/auth/authorize";
import { PasswordPolicyService } from "@/lib/services/auth/password-policy.service";

const days = (max: number) => z.coerce.number().int().min(0).max(max);

const policySchema = z
  .object({
    min_length: z.coerce.number().int().min(6, "At least 6 characters").max(64),
    require_uppercase: z.boolean(),
    require_lowercase: z.boolean(),
    require_number: z.boolean(),
    require_symbol: z.boolean(),
    expiry_time_days: days(3650),
    reminder_start_days: days(365),
    grace_period_days: days(90),
    max_failed_attempts: z.coerce.number().int().min(0).max(50),
    lockout_minutes: z.coerce.number().int().min(0).max(10080),
    require_mfa: z.enum(["off", "admins", "all"]).default("off"),
    mfa_grace_until: z
      .union([z.iso.date(), z.literal(""), z.null()])
      .optional()
      .transform((v) => v || null),
  })
  .refine((p) => !p.expiry_time_days || p.reminder_start_days < p.expiry_time_days, {
    path: ["reminder_start_days"],
    message: "Reminders must start before the password expires",
  });

export async function GET() {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json({ data: await PasswordPolicyService.get(auth.ctx.companyId) });
  } catch (err) {
    console.error("[PASSWORD SETTINGS] GET", err);
    return NextResponse.json({ error: "Could not load the password settings" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  const parsed = policySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Those settings aren't valid" }, { status: 400 });
  }
  try {
    return NextResponse.json({ data: await PasswordPolicyService.save(auth.ctx.companyId, auth.ctx.userId, parsed.data) });
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") {
      return NextResponse.json({ error: "Run scripts/sql/2026-12-30_password_policy_and_sessions.sql first." }, { status: 500 });
    }
    console.error("[PASSWORD SETTINGS] PUT", err);
    return NextResponse.json({ error: "Could not save the password settings" }, { status: 500 });
  }
}
