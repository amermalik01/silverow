// app/api/support/tickets/[id]/follow-up/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketCommunicationService } from "@/lib/services/support/ticket-details.service";
import { supportFollowUpSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");

/** Sets the next follow-up date and its reminder. */
export const PUT = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportFollowUpSchema.parse(await req.json());

    await SupportTicketCommunicationService.setFollowUp(auth, id, input);

    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    return ticketErrorResponse(err, "Could not save the follow-up");
  }
});
