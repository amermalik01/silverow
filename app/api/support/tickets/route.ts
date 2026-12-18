// app/api/support/tickets/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";
import { supportTicketCreateSchema, supportTicketFilterSchema } from "@/lib/validations/support-ticket.schema";

import { searchParamsOf, ticketErrorResponse } from "./_shared";

export const GET = withPermission("support_ticket.view", async (req, _context: unknown, auth) => {
  try {
    const filter = supportTicketFilterSchema.parse(searchParamsOf(req));

    return NextResponse.json({ data: await SupportTicketService.list(auth, filter) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load support tickets");
  }
});

export const POST = withPermission("support_ticket.create", async (req, _context: unknown, auth) => {
  try {
    const input = supportTicketCreateSchema.parse(await req.json());

    return NextResponse.json({ data: await SupportTicketService.create(auth, input) }, { status: 201 });
  } catch (err) {
    return ticketErrorResponse(err, "Could not save the ticket");
  }
});
