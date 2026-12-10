// app/api/emails/documents/route.ts
// Recent documents of one kind that can be emailed (search by number or customer/supplier).

import { NextResponse } from "next/server";

import { EmailService } from "@/lib/services/email/email.service";
import { templateKeySchema } from "@/lib/validations/email.schema";

import { authorizeTemplate, emailErrorResponse } from "../_shared";

export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const key = templateKeySchema.parse(params.get("template_key") ?? "");
    const access = await authorizeTemplate(key);
    if (!access.ok) return access.response;

    return NextResponse.json({ data: await EmailService.documents(access.ctx, key, params.get("search") ?? "") });
  } catch (err) {
    return emailErrorResponse(err, "Could not load documents");
  }
}
