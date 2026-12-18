// app/api/support/tickets/[id]/participants/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketCommunicationService } from "@/lib/services/support/ticket-details.service";
import { supportParticipantSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");

/** Adds a colleague who follows the ticket. */
export const POST = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportParticipantSchema.parse(await req.json());

    await SupportTicketCommunicationService.addParticipant(auth, id, input.user_id);

    return NextResponse.json({ data: { ok: true } }, { status: 201 });
  } catch (err) {
    return ticketErrorResponse(err, "Could not add the participant");
  }
});
