// app/api/me/mfa/confirm/route.ts — POST { code }: turns two-factor on; returns the recovery codes once.

import { z } from "zod";

import { MfaService } from "@/lib/services/auth/mfa.service";

import { ok, withMe } from "../_shared";

const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the app") });

export const POST = withMe(
  "Could not turn on two-factor authentication",
  async (req, auth) => ok(await MfaService.confirmSetup(auth.userId, schema.parse(await req.json()).code)),
  true,
);
