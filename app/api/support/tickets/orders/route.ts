// app/api/support/tickets/orders/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketService } from "@/lib/services/support/ticket.service";

import { ticketErrorResponse } from "../_shared";

const customerIdSchema = z
  .union([z.guid("Unknown customer"), z.literal("")])
  .transform((value) => (value ? value : null));

/** Sales orders a ticket can be about; only the customer's own when `customer_id` is given. */
export const GET = withPermission("support_ticket.view", async (req, _context: unknown, auth) => {
  try {
    const params = new URL(req.url).searchParams;
    const search = (params.get("search") ?? "").trim().slice(0, 100);
    const customerId = customerIdSchema.parse(params.get("customer_id") ?? "");

    return NextResponse.json({ data: await SupportTicketService.searchOrders(auth, search, customerId) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load sales orders");
  }
});
