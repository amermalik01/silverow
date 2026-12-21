// app/api/inventory/transfer-stock/templates/route.ts
// GET: saved stock transfer templates. POST { name, data }: save one (same name overwrites).

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { TransferTemplateService, cleanTransferTemplateData } from "@/lib/services/inventory/transfer-template.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const data = await TransferTemplateService.list(companyId);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Stock transfer templates list error:", err);
    return NextResponse.json({ error: "Could not load the transfer templates." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as { name?: unknown; data?: unknown };
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    if (!name) return NextResponse.json({ error: "Please give the template a name." }, { status: 400 });

    const data = cleanTransferTemplateData(body.data);
    if (!data.lines.length) {
      return NextResponse.json({ error: "Add at least one line with an item before saving a template." }, { status: 400 });
    }

    const session = await getServerSession(authOptions);
    const template = await TransferTemplateService.save(companyId, name, data, session?.user?.id ?? null);
    return NextResponse.json({ data: template });
  } catch (err) {
    console.error("Stock transfer template save error:", err);
    return NextResponse.json({ error: "Could not save the template." }, { status: 500 });
  }
}
