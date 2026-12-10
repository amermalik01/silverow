// app/api/setup/emails/log/route.ts
// Every email the company sent (latest 100). Admins only.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmailService } from "@/lib/services/email/email.service";

import { emailErrorResponse } from "../../../emails/_shared";

export const GET = withPermission("admin", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await EmailService.history(auth, {}) });
  } catch (err) {
    return emailErrorResponse(err, "Could not load sent emails");
  }
});
