// app/api/me/documents/route.ts
// GET: the documents on my own record that I added or HR shares with me. Only a login is needed.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { EmployeeDocumentService } from "@/lib/services/hr/employee-document.service";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: await EmployeeDocumentService.mine(self) });
  } catch (err) {
    console.error("[MY DOCUMENTS]", err);
    return NextResponse.json({ error: "Could not load your documents" }, { status: 500 });
  }
});
