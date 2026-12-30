// app/api/me/mfa/disable/route.ts — POST { password, code }: turns two-factor off.

import { z } from "zod";

import { MfaService } from "@/lib/services/auth/mfa.service";

import { ok, withMe } from "../_shared";

const schema = z.object({
  password: z.string().min(1, "Enter your password").max(100),
  code: z.string().trim().min(6, "Enter a code from the app or a recovery code").max(20),
});

export const POST = withMe(
  "Could not turn off two-factor authentication",
  async (req, auth) => {
    const body = schema.parse(await req.json());
    await MfaService.disable(auth.userId, body.password, body.code);
    return ok({ enabled: false });
  },
  true,
);
