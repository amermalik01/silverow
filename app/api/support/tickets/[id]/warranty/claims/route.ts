// app/api/support/tickets/[id]/warranty/claims/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketWarrantyService } from "@/lib/services/support/ticket-details.service";
import { supportClaimCreateSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../../_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown ticket");

/** Raises a warranty claim to a supplier; numbered from the Warranty Claims series (WC-0001). */
export const POST = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const input = supportClaimCreateSchema.parse(await req.json());

    return NextResponse.json({ data: await SupportTicketWarrantyService.addClaim(auth, id, input) }, { status: 201 });
  } catch (err) {
    return ticketErrorResponse(err, "Could not create the claim");
  }
});
