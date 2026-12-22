// app/api/parties/[id]/rebates/settlements/route.ts
//   GET ?side=SALES|PURCHASE → the party's rebate settlements (credit / debit notes), newest first.

import { NextResponse } from "next/server";

import { actor, apiError } from "@/app/api/rebates/_shared";
import { guardPartyRecord } from "@/lib/services/parties/party-access";
import { listSettlements } from "@/lib/services/rebates/rebate-settlement.service";

type Context = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Context) {
  try {
    const { id } = await params;
    const guard = await guardPartyRecord(id, "view", "any");
    if (guard instanceof NextResponse) return guard;
    const { companyId } = await actor();
    const side = new URL(req.url).searchParams.get("side") === "PURCHASE" ? "PURCHASE" : "SALES";
    return NextResponse.json({ data: await listSettlements(companyId, id, side) });
  } catch (e) {
    return apiError(e);
  }
}
