// app/api/energy/site/[id]/optimizer-history/route.ts
// GET: every change of the site's Optimizer (old -> new value, who, when), newest first.

import { NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { EnergySiteService } from "@/lib/services/energy/sites/sites.service";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Site not found." }, { status: 404 });

  try {
    const data = await EnergySiteService.optimizerHistory(companyId, id);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Optimizer history error:", error);
    return NextResponse.json({ error: "Could not load the optimizer history." }, { status: 500 });
  }
}
