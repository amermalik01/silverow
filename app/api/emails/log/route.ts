// app/api/emails/log/route.ts
// Emails sent for one kind of document (optionally one document).

import { NextResponse } from "next/server";
import { z } from "zod";

import { EmailService } from "@/lib/services/email/email.service";
import { templateKeySchema } from "@/lib/validations/email.schema";

import { authorizeTemplate, emailErrorResponse } from "../_shared";

export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const key = templateKeySchema.parse(params.get("template_key") ?? "");
    const recordId = params.get("record_id") ? z.guid("Unknown document").parse(params.get("record_id")) : undefined;
    const access = await authorizeTemplate(key);
    if (!access.ok) return access.response;

    return NextResponse.json({ data: await EmailService.history(access.ctx, { template_key: key, record_id: recordId }) });
  } catch (err) {
    return emailErrorResponse(err, "Could not load sent emails");
  }
}
