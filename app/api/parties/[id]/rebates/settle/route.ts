// app/api/parties/[id]/rebates/settle/route.ts
// Settle all of a customer's / supplier's rebates at once.
//   GET  ?side=SALES|PURCHASE&upTo=YYYY-MM-DD → what would be settled
//   POST { side, upTo, postingDate }          → one credit note / debit note per currency
// Needs Edit on the party's area (Setup › Roles).

import { NextResponse } from "next/server";

import { actor, apiError } from "@/app/api/rebates/_shared";
import { guardPartyRecord } from "@/lib/services/parties/party-access";
import { RebateError } from "@/lib/services/rebates/rebate.service";
import { previewSettlement, settleRebates, type RebateSide } from "@/lib/services/rebates/rebate-settlement.service";

type Context = { params: Promise<{ id: string }> };

const sideOf = (v: unknown): RebateSide => {
  if (v === "SALES" || v === "PURCHASE") return v;
  throw new RebateError("Choose the rebate side (SALES or PURCHASE).", 422);
};

export async function GET(req: Request, { params }: Context) {
  try {
    const { id } = await params;
    const guard = await guardPartyRecord(id, "edit", "any");
    if (guard instanceof NextResponse) return guard;
    const { companyId } = await actor();
    const sp = new URL(req.url).searchParams;
    return NextResponse.json({ data: await previewSettlement(companyId, { partyId: id, side: sideOf(sp.get("side")) }, sp.get("upTo") ?? "") });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request, { params }: Context) {
  try {
    const { id } = await params;
    const guard = await guardPartyRecord(id, "edit", "any");
    if (guard instanceof NextResponse) return guard;
    const { companyId, userId } = await actor();
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    return NextResponse.json({ data: await settleRebates(companyId, { partyId: id, side: sideOf(body?.side) }, body, userId) });
  } catch (e) {
    return apiError(e);
  }
}
