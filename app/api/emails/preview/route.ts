// app/api/emails/preview/route.ts
// What an email will look like. Without record_id a sample document is used.
// Previewing unsaved wording (draft) is for admins editing templates.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { EmailService } from "@/lib/services/email/email.service";
import { emailPreviewSchema } from "@/lib/validations/email.schema";

import { authorizeTemplate, emailErrorResponse } from "../_shared";

export async function POST(req: Request) {
  try {
    const input = emailPreviewSchema.parse(await req.json());
    const access = input.draft ? await authorize("admin") : await authorizeTemplate(input.template_key, input.source);
    if (!access.ok) return access.response;

    return NextResponse.json({
      data: await EmailService.preview(access.ctx, input.template_key, input.record_id, {
        draft: input.draft,
        note: input.note,
        files: input.files,
        source: input.source,
      }),
    });
  } catch (err) {
    return emailErrorResponse(err, "Could not build the preview");
  }
}
