// app/api/support/tickets/[id]/history/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketHistoryService } from "@/lib/services/support/ticket-details.service";
import { supportHistoryFilterSchema } from "@/lib/validations/support-ticket-details.schema";

import { searchParamsOf, ticketErrorResponse } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");
const limitSchema = z.coerce.number().int().min(1).max(500).catch(500);

/** Everything that happened on the ticket, newest first. `?type=&user=&from=&to=` filter it. */
export const GET = withPermission("support_ticket.view", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const { limit, ...params } = searchParamsOf(req);
    const filter = supportHistoryFilterSchema.parse(params);

    return NextResponse.json({
      data: await SupportTicketHistoryService.list(auth, id, filter, limitSchema.parse(limit ?? 500)),
    });
  } catch (err) {
    return ticketErrorResponse(err, "Could not load the history");
  }
});
