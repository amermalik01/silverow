// app/api/parties/listing/route.ts

import { NextRequest, NextResponse } from "next/server";
import { partyAccess, partyDenied, roleFromType } from "@/lib/services/parties/party-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import {
  PartyService,
  PartyRecord,
} from "@/lib/services/parties/party.service";
import { FetchParams, FetchResponse } from "@/types/table";

interface ListingRequestBody extends FetchParams {
  role: string;
}

export async function POST(req: NextRequest) {
  try {
    const access = await partyAccess();
    if (access instanceof NextResponse) return access;
    const companyId = access.companyId;

    const body = (await req.json()) as ListingRequestBody;
    const { role, ...params } = body;

    // Listing an area needs View on it
    const listRole = roleFromType(role);
    if (!listRole) return NextResponse.json({ success: false, error: "Unknown party role." }, { status: 400 });
    if (!access.can(listRole, "view")) return partyDenied("view", [listRole]);

    const result: FetchResponse<PartyRecord> = await PartyService.listPaginated(
      companyId,
      role,
      params,
    );

    return NextResponse.json({
      data: result.data,
      totalRecords: result.totalRecords,
    });
  } catch (err) {
    console.error("Party listing error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load directory records" },
      { status: 500 },
    );
  }
}
