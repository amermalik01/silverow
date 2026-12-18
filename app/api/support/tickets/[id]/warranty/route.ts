// app/api/support/tickets/[id]/warranty/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketWarrantyService } from "@/lib/services/support/ticket-details.service";
import { supportWarrantyDatesSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");

/** Purchase date, warranty end, what is on warranty and the claims made. */
export const GET = withPermission("support_ticket.view", async (_req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);

    return NextResponse.json({ data: await SupportTicketWarrantyService.get(auth, id) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load the warranty");
  }
});

export const PUT = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportWarrantyDatesSchema.parse(await req.json());

    await SupportTicketWarrantyService.setDates(auth, id, input);

    return NextResponse.json({ data: await SupportTicketWarrantyService.get(auth, id) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not save the warranty dates");
  }
});
