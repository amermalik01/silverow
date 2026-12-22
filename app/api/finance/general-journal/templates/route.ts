// app/api/finance/general-journal/templates/route.ts
// GET: saved general journal templates. POST { name, data }: save one (same name overwrites).

import { NextRequest, NextResponse } from "next/server";
import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { JournalTemplateService, cleanTemplateData } from "@/lib/services/finance/journal-template.service";

export const dynamic = "force-dynamic";

async function handleGET() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const data = await JournalTemplateService.list(companyId);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Journal templates list error:", err);
    return NextResponse.json({ error: "Could not load the journal templates." }, { status: 500 });
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as { name?: unknown; data?: unknown };
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    if (!name) return NextResponse.json({ error: "Please give the template a name." }, { status: 400 });

    const data = cleanTemplateData(body.data);
    if (!data.lines.some((l) => l.account_id)) {
      return NextResponse.json({ error: "Add at least one line with an account before saving a template." }, { status: 400 });
    }

    const session = await getServerSession(authOptions);
    const template = await JournalTemplateService.save(companyId, name, data, session?.user?.id ?? null);
    return NextResponse.json({ data: template });
  } catch (err) {
    console.error("Journal template save error:", err);
    return NextResponse.json({ error: "Could not save the template." }, { status: 500 });
  }
}

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const GET = withFinancePermission([["gl_journal", "view"]], handleGET);
export const POST = withFinancePermission([["gl_journal", "create"]], handlePOST);
