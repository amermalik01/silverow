// app/api/support/tickets/summary/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";
import { supportTicketSummarySchema } from "@/lib/validations/support-ticket.schema";

import { searchParamsOf, ticketErrorResponse } from "../_shared";

export const GET = withPermission("support_ticket.view", async (req, _context: unknown, auth) => {
  try {
    const { range } = supportTicketSummarySchema.parse(searchParamsOf(req));

    return NextResponse.json({ data: await SupportTicketService.summary(auth, range) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load the ticket summary");
  }
});
