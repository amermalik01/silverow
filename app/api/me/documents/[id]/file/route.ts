// app/api/me/documents/[id]/file/route.ts
// GET: one of my own documents, to open in the browser or (?download=1) to save. Downloads are remembered
// for "Recent Downloads".

import { NextResponse } from "next/server";
import { z } from "zod";

import { withSelf } from "@/lib/auth/self";
import { storedFileResponse } from "@/lib/http/stored-file";
import { EmployeeDocumentService } from "@/lib/services/hr/employee-document.service";

const notFound = () => NextResponse.json({ error: "Document not found" }, { status: 404 });

export const GET = withSelf(async (req, context: { params: Promise<{ id: string }> }, self) => {
  try {
    const id = z.guid().safeParse((await context.params).id);
    if (!id.success) return notFound();

    const file = await EmployeeDocumentService.myFile(self, id.data);
    if (!file) return notFound();

    const download = new URL(req.url).searchParams.get("download") === "1";
    const response = await storedFileResponse(file, download);
    if (download && response.ok) await EmployeeDocumentService.logDownload(self, file.id);

    return response;
  } catch (err) {
    console.error("[MY DOCUMENTS FILE]", err);
    return NextResponse.json({ error: "Could not open the document" }, { status: 500 });
  }
});
