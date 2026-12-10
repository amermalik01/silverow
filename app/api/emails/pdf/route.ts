// app/api/emails/pdf/route.ts
// The quote, order or invoice as the PDF that is attached to its email. Opens in the browser.
// Without record_id a sample document is used (for the template editor).

import { z } from "zod";

import { EmailError, EmailService } from "@/lib/services/email/email.service";
import { emailSourceSchema, templateKeySchema } from "@/lib/validations/email.schema";

import { authorizeTemplate, emailErrorResponse } from "../_shared";

export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const key = templateKeySchema.parse(params.get("template_key") ?? "");
    const recordId = z.guid("Choose a document").nullable().parse(params.get("record_id") || null);
    const source = emailSourceSchema.parse(params.get("source") || undefined);
    if (source === "prospect_offer" && key !== "sales_quote") throw new EmailError("A price offer is emailed as a sales quote", 400);
    const access = await authorizeTemplate(key, source);
    if (!access.ok) return access.response;

    const { name, bytes } = await EmailService.documentPdf(access.ctx, key, recordId, source);
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${name.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return emailErrorResponse(err, "Could not make the PDF");
  }
}
