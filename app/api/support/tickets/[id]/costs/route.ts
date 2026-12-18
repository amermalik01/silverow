// app/api/support/tickets/[id]/costs/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketCostService } from "@/lib/services/support/ticket-details.service";
import { supportCostsSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");

/** Parts and services used on the ticket, their notes and the VAT rate for the summary. */
export const GET = withPermission("support_ticket.view", async (_req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);

    return NextResponse.json({ data: await SupportTicketCostService.get(auth, id) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load parts and services");
  }
});

/** Saves the parts and services as they are on screen. */
export const PUT = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportCostsSchema.parse(await req.json());

    await SupportTicketCostService.save(auth, id, input);

    return NextResponse.json({ data: await SupportTicketCostService.get(auth, id) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not save parts and services");
  }
});
