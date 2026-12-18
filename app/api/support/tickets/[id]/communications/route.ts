// app/api/support/tickets/[id]/communications/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { COMM_CHANNELS } from "@/lib/support/ticket-options";
import { SupportTicketCommunicationService } from "@/lib/services/support/ticket-details.service";
import { supportCommunicationSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");
const channelSchema = z
  .union([z.enum(COMM_CHANNELS), z.literal("")])
  .transform((value) => (value ? value : null));

/** The ticket's communication, newest first, with counts and participants. `?channel=` narrows it. */
export const GET = withPermission("support_ticket.view", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const channel = channelSchema.parse(new URL(req.url).searchParams.get("channel") ?? "");

    return NextResponse.json({ data: await SupportTicketCommunicationService.list(auth, id, channel) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load the communication");
  }
});

/** Records an email, call, note or WhatsApp message on the ticket. Nothing is sent. */
export const POST = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportCommunicationSchema.parse(await req.json());

    await SupportTicketCommunicationService.add(auth, id, input);

    return NextResponse.json({ data: { ok: true } }, { status: 201 });
  } catch (err) {
    return ticketErrorResponse(err, "Could not save the message");
  }
});
