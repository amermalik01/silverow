// app/api/setup/emails/templates/route.ts
// All document email templates, with what each one is for, the placeholders and the table columns that can be added. Admins only.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { PLACEHOLDERS, PURPOSE_INFO, TEMPLATE_INFO } from "@/lib/email/defaults";
import { sendingAddress } from "@/lib/email/mailer";
import { EmailService } from "@/lib/services/email/email.service";

import { emailErrorResponse } from "../../../emails/_shared";

export const GET = withPermission("admin", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({
      data: {
        templates: await EmailService.templates(auth.companyId),
        info: Object.fromEntries(
          Object.entries(TEMPLATE_INFO).map(([k, v]) => [k, { label: v.label, badge: v.badge, icon: v.icon, party: v.party }]),
        ),
        purposes: PURPOSE_INFO,
        placeholders: PLACEHOLDERS,
        fields: await EmailService.fieldGroups(),
        sending_address: sendingAddress(null),
      },
    });
  } catch (err) {
    return emailErrorResponse(err, "Could not load email templates");
  }
});
