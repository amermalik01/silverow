// app/api/finance/general-journal/templates/[templateId]/route.ts
// DELETE: remove a saved general journal template.

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { JournalTemplateService } from "@/lib/services/finance/journal-template.service";

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { templateId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(templateId)) return NextResponse.json({ error: "Template not found." }, { status: 404 });
    const removed = await JournalTemplateService.remove(companyId, templateId);
    if (!removed) return NextResponse.json({ error: "Template not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Journal template delete error:", err);
    return NextResponse.json({ error: "Could not delete the template." }, { status: 500 });
  }
}
