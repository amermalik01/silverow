// app/api/support/tickets/customers/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";

import { ticketErrorResponse } from "../_shared";

/** Customers a ticket can be for, with their email and phone. Anyone who can see tickets may look them up. */
export const GET = withPermission("support_ticket.view", async (req, _context: unknown, auth) => {
  try {
    const search = (new URL(req.url).searchParams.get("search") ?? "").trim().slice(0, 100);

    return NextResponse.json({ data: await SupportTicketService.searchCustomers(auth, search) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load customers");
  }
});
