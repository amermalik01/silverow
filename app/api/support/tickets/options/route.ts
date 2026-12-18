// app/api/support/tickets/options/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";

import { ticketErrorResponse } from "../_shared";

export const GET = withPermission("support_ticket.view", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await SupportTicketService.options(auth) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load the ticket options");
  }
});
