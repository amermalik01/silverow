//  app/api/migration/upload/route.ts
// Reads an uploaded migration spreadsheet (nothing is saved). Data Migration users only.

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { parseXlsx } from "@/lib/migration/xlsx.parser";

const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const auth = await authorize("data_migration.view");
  if (!auth.ok) return auth.response;

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") {
    return NextResponse.json({ error: "Choose a spreadsheet file" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "The file is larger than 10 MB" }, { status: 413 });
  }
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    return NextResponse.json({ rows: parseXlsx(buffer) });
  } catch (err) {
    console.error("[MIGRATION] upload parse failed:", err);
    return NextResponse.json({ error: "The file could not be read" }, { status: 400 });
  }
}
