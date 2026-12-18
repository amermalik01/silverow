// app/api/support/tickets/suppliers/route.ts

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketWarrantyService } from "@/lib/services/support/ticket-details.service";

import { ticketErrorResponse } from "../_shared";

/** Suppliers a warranty claim can go to. */
export const GET = withPermission("support_ticket.view", async (req, _context: unknown, auth) => {
  try {
    const search = (new URL(req.url).searchParams.get("search") ?? "").trim().slice(0, 100);

    return NextResponse.json({ data: await SupportTicketWarrantyService.searchSuppliers(auth, search) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load suppliers");
  }
});
