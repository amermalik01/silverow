// app/api/me/mfa/setup/route.ts — POST: a new key for the authenticator app (QR code + key).

import { MfaService } from "@/lib/services/auth/mfa.service";

import { ok, withMe } from "../_shared";

export const POST = withMe("Could not start the set-up", async (_req, auth) => ok(await MfaService.startSetup(auth.userId)));
