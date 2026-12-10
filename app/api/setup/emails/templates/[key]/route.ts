// app/api/setup/emails/templates/[key]/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { EmailService } from "@/lib/services/email/email.service";
import { emailTemplateSchema, templateKeySchema } from "@/lib/validations/email.schema";

import { emailErrorResponse } from "../../../../emails/_shared";

type Context = { params: Promise<{ key: string }> };

export const PUT = withPermission("admin", async (req, context: Context, auth) => {
  try {
    const key = templateKeySchema.parse((await context.params).key);
    const input = emailTemplateSchema.parse(await req.json());
    return NextResponse.json({ data: await EmailService.updateTemplate(auth, key, input) });
  } catch (err) {
    return emailErrorResponse(err, "Could not save the template");
  }
});
