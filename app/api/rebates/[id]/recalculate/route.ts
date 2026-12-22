// app/api/rebates/[id]/recalculate/route.ts
// POST: records rebates for posted documents in the agreement's period that have none yet
// (e.g. invoices posted before the agreement was activated). Safe to run more than once.

import { NextResponse } from "next/server";

import { actor, apiError } from "@/app/api/rebates/_shared";
import { guardPartyRecord } from "@/lib/services/parties/party-access";
import { RebateService } from "@/lib/services/rebates/rebate.service";
import { recalculateAgreement } from "@/lib/services/rebates/rebate-posting.service";

type Context = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Context) {
  try {
    const { companyId } = await actor();
    const { id } = await params;
    const agreement = await RebateService.get(companyId, id);
    // Party rebates: Edit on the party's area
    const guard = await guardPartyRecord(agreement.party_id, "edit", "any");
    if (guard instanceof NextResponse) return guard;
    return NextResponse.json({ data: await recalculateAgreement(companyId, id) });
  } catch (e) {
    return apiError(e);
  }
}
