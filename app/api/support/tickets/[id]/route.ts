// app/api/support/tickets/[id]/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";
import {
  supportTicketQuickChangeSchema,
  supportTicketUpdateSchema,
} from "@/lib/validations/support-ticket.schema";

import { ticketErrorResponse } from "../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");

export const GET = withPermission("support_ticket.view", async (_req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);

    return NextResponse.json({ data: await SupportTicketService.find(auth, id) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load the ticket");
  }
});

export const PUT = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportTicketUpdateSchema.parse(await req.json());

    await SupportTicketService.update(auth, id, input);

    return NextResponse.json({ data: await SupportTicketService.find(auth, id) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not save the ticket");
  }
});

/** Quick status / priority change from the ⋮ menu. */
export const PATCH = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const change = supportTicketQuickChangeSchema.parse(await req.json());

    return NextResponse.json({ data: await SupportTicketService.quickChange(auth, id, change) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not change the ticket");
  }
});
