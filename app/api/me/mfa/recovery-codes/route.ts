// app/api/me/mfa/recovery-codes/route.ts — POST { code }: a new set of recovery codes (shown once).

import { z } from "zod";

import { MfaService } from "@/lib/services/auth/mfa.service";

import { ok, withMe } from "../_shared";

const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the app") });

export const POST = withMe(
  "Could not make new recovery codes",
  async (req, auth) => ok(await MfaService.regenerateCodes(auth.userId, schema.parse(await req.json()).code)),
  true,
);
