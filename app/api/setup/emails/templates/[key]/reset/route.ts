// app/api/setup/emails/templates/[key]/reset/route.ts
// Puts the built-in wording back.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmailService } from "@/lib/services/email/email.service";
import { templateKeySchema } from "@/lib/validations/email.schema";

import { emailErrorResponse } from "../../../../../emails/_shared";

type Context = { params: Promise<{ key: string }> };

export const POST = withPermission("admin", async (_req, context: Context, auth) => {
  try {
    const key = templateKeySchema.parse((await context.params).key);
    return NextResponse.json({ data: await EmailService.resetTemplate(auth, key) });
  } catch (err) {
    return emailErrorResponse(err, "Could not restore the template");
  }
});
