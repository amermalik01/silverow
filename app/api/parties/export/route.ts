// app/api/parties/export/route.ts
//
// Export a party list (Customers, Suppliers, CRM Leads, SRM Vendors).
// POST { role, search?, filters?, sortBy?, sortOrder?, ... } → { data, total, truncated }
// Same filters and sorting as the list (POST /api/parties/listing), without paging.
// Needs Export on the area (e.g. customer.export); company admins always pass.

import { NextRequest, NextResponse } from "next/server";

import { guardPartyRoles, roleFromType } from "@/lib/services/parties/party-access";
import { PartyService, type PartyRecord } from "@/lib/services/parties/party.service";
import type { FetchParams } from "@/types/table";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Most rows one export returns. */
const MAX_ROWS = 20000;
const PAGE = 500;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as (FetchParams & { role?: string }) | null;
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });

    const role = roleFromType(body.role);
    if (!role) return NextResponse.json({ error: "Unknown party role." }, { status: 400 });

    const access = await guardPartyRoles([role], "export");
    if (access instanceof NextResponse) return access;

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { role: _role, page: _page, pageSize: _size, ...params } = body;

    const data: PartyRecord[] = [];
    let total = 0;
    for (let page = 1; data.length < MAX_ROWS; page++) {
      const result = await PartyService.listPaginated(access.companyId, role, { ...params, page, pageSize: PAGE });
      total = result.totalRecords;
      data.push(...result.data);
      if (result.data.length < PAGE || data.length >= total) break;
    }

    return NextResponse.json(
      { data: data.slice(0, MAX_ROWS), total, truncated: total > MAX_ROWS },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("Party export error:", err);
    return NextResponse.json({ error: "Failed to export the list." }, { status: 500 });
  }
}
