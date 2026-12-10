// app/api/emails/send/route.ts
// Emails a quote, order or invoice to the customer or supplier, and logs it.

import { NextResponse } from "next/server";

import { EmailService } from "@/lib/services/email/email.service";
import { emailSendSchema } from "@/lib/validations/email.schema";

import { authorizeTemplate, emailErrorResponse } from "../_shared";

export async function POST(req: Request) {
  try {
    const input = emailSendSchema.parse(await req.json());
    const access = await authorizeTemplate(input.template_key, input.source);
    if (!access.ok) return access.response;

    return NextResponse.json({ data: await EmailService.send(access.ctx, input) }, { status: 201 });
  } catch (err) {
    return emailErrorResponse(err, "Could not send the email");
  }
}
