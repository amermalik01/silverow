// app/api/setup/emails/test/route.ts
// Sends a test of a template (a real document or the sample) to one address. Admins only.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmailService } from "@/lib/services/email/email.service";
import { emailTestSchema } from "@/lib/validations/email.schema";

import { emailErrorResponse } from "../../../emails/_shared";

export const POST = withPermission("admin", async (req, _context: unknown, auth) => {
  try {
    const input = emailTestSchema.parse(await req.json());
    return NextResponse.json(
      { data: await EmailService.sendTest(auth, input.template_key, input.to, input.record_id, input.draft) },
      { status: 201 },
    );
  } catch (err) {
    return emailErrorResponse(err, "Could not send the test email");
  }
});
