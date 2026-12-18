// app/api/support/tickets/[id]/warranty/claims/[claimId]/route.ts

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { SupportTicketWarrantyService } from "@/lib/services/support/ticket-details.service";
import { supportClaimStatusSchema } from "@/lib/validations/support-ticket-details.schema";

import { ticketErrorResponse } from "../../../../_shared";

type Context = { params: Promise<{ id: string; claimId: string }> };

const idSchema = z.guid("Unknown ticket");
const claimIdSchema = z.guid("Unknown claim");

/** Changes a claim's status. Returns the previous status so it can be undone. */
export const PATCH = withPermission("support_ticket.edit", async (req, context: Context, auth) => {
  try {
    const params = await context.params;
    const id = idSchema.parse(params.id);
    const claimId = claimIdSchema.parse(params.claimId);
    const { status } = supportClaimStatusSchema.parse(await req.json());

    return NextResponse.json({ data: await SupportTicketWarrantyService.setClaimStatus(auth, id, claimId, status) });
  } catch (err) {
    return ticketErrorResponse(err, "Could not change the claim");
  }
});
