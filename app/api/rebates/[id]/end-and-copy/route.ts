// app/api/rebates/[id]/end-and-copy/route.ts
// POST: ends an active agreement today and copies it into a new draft (active agreements can't be edited).

import { NextResponse } from "next/server";

import { actor, apiError } from "@/app/api/rebates/_shared";
import { guardPartyRecord } from "@/lib/services/parties/party-access";
import { RebateService } from "@/lib/services/rebates/rebate.service";

type Context = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Context) {
  try {
    const { companyId, userId } = await actor();
    const { id } = await params;
    const agreement = await RebateService.get(companyId, id);
    const guard = await guardPartyRecord(agreement.party_id, "edit", "any");
    if (guard instanceof NextResponse) return guard;
    return NextResponse.json({ data: await RebateService.endAndCopy(companyId, id, userId) });
  } catch (e) {
    return apiError(e);
  }
}
