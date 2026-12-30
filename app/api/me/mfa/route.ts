// app/api/me/mfa/route.ts — GET: my two-factor status.

import { MfaService } from "@/lib/services/auth/mfa.service";

import { ok, withMe } from "./_shared";

export const GET = withMe("Could not load two-factor authentication", async (_req, auth) => ok(await MfaService.status(auth.userId)));
