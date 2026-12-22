// app/api/rebates/[id]/settle/route.ts
//   GET  ?upTo=YYYY-MM-DD           → what would be settled (per currency and agreement)
//   POST { upTo, postingDate }      → creates and posts the credit note (customer) / debit note (supplier),
//                                     marks the earned records Settled
// Needs Edit on the party's area (Setup › Roles).

import { NextResponse } from "next/server";

import { actor, apiError } from "@/app/api/rebates/_shared";
import { guardPartyRecord } from "@/lib/services/parties/party-access";
import { RebateService } from "@/lib/services/rebates/rebate.service";
import { previewSettlement, settleRebates } from "@/lib/services/rebates/rebate-settlement.service";

type Context = { params: Promise<{ id: string }> };

async function check(id: string, companyId: string) {
  const agreement = await RebateService.get(companyId, id);
  const guard = await guardPartyRecord(agreement.party_id, "edit", "any");
  return guard instanceof NextResponse ? guard : null;
}

export async function GET(req: Request, { params }: Context) {
  try {
    const { companyId } = await actor();
    const { id } = await params;
    const denied = await check(id, companyId);
    if (denied) return denied;
    const upTo = new URL(req.url).searchParams.get("upTo") ?? "";
    return NextResponse.json({ data: await previewSettlement(companyId, { rebateId: id }, upTo) });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request, { params }: Context) {
  try {
    const { companyId, userId } = await actor();
    const { id } = await params;
    const denied = await check(id, companyId);
    if (denied) return denied;
    return NextResponse.json({ data: await settleRebates(companyId, { rebateId: id }, await req.json().catch(() => null), userId) });
  } catch (e) {
    return apiError(e);
  }
}
