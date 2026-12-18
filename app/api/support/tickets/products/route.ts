// app/api/support/tickets/products/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";

import { ticketErrorResponse } from "../_shared";

/** Products (items) a ticket can be about. Anyone who can see tickets may look them up to create or edit one. */
export const GET = withPermission("support_ticket.view", async (req, _context: unknown, auth) => {
  try {
    const search = (new URL(req.url).searchParams.get("search") ?? "").trim().slice(0, 100);

    return NextResponse.json({ data: await SupportTicketService.searchProducts(auth, search) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load products");
  }
});
