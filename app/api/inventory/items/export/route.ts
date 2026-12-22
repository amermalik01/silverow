// app/api/inventory/items/export/route.ts
//
// Export the item list. POST FetchParams (search, filters, sort) → { data, total, truncated }
// Same filters and sorting as the list (POST /api/inventory/items/listings), without paging.
// Needs Items → Export (product.export); company admins always pass.

import { NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { withItemPermission } from "@/lib/services/inventory/item-access";
import { ItemsService } from "@/lib/services/inventory/Items.service";
import type { FetchParams } from "@/types/table";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_ROWS = 20000;
const PAGE = 500;

async function handlePOST(req: Request) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = (await req.json().catch(() => null)) as FetchParams | null;
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { page: _page, pageSize: _size, ...params } = body;

    const data: unknown[] = [];
    let total = 0;
    for (let page = 1; data.length < MAX_ROWS; page++) {
      const result = await ItemsService.listPaginated(companyId, { ...params, page, pageSize: PAGE });
      total = result.totalRecords;
      data.push(...result.data);
      if (result.data.length < PAGE || data.length >= total) break;
    }

    return NextResponse.json(
      { data: data.slice(0, MAX_ROWS), total, truncated: total > MAX_ROWS },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("Item export error:", err);
    return NextResponse.json({ error: "Failed to export the item list." }, { status: 500 });
  }
}

export const POST = withItemPermission("export", handlePOST);
