// app/api/setup/emails/senders/route.ts
// Who company emails come from (sales, purchases, accounts, support, HR, general). Admins only.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmailService } from "@/lib/services/email/email.service";
import { emailSendersUpdateSchema } from "@/lib/validations/email.schema";

import { emailErrorResponse } from "../../../emails/_shared";

export const GET = withPermission("admin", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await EmailService.senders(auth.companyId) });
  } catch (err) {
    return emailErrorResponse(err, "Could not load email addresses");
  }
});

export const PUT = withPermission("admin", async (req, _context: unknown, auth) => {
  try {
    const input = emailSendersUpdateSchema.parse(await req.json());
    return NextResponse.json({ data: await EmailService.updateSenders(auth, input.senders) });
  } catch (err) {
    return emailErrorResponse(err, "Could not save email addresses");
  }
});
