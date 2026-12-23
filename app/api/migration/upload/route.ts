// app/api/migration/upload/route.ts
//
// POST multipart { file } → { rows, headers }: the first sheet of an Excel / CSV file, blank rows
// left out, each row with its Excel row number in `__row`.

import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { MigrationError } from "@/lib/migration/migration.types";
import { parseXlsx } from "@/lib/migration/xlsx.parser";

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new MigrationError("Choose a file to upload.", 400);
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new MigrationError("Upload an Excel (.xlsx, .xls) or CSV file.", 400);
    if (file.size > MAX_BYTES) throw new MigrationError("The file is larger than 5 MB.", 413);

    const { rows, headers } = parseXlsx(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ rows, headers });
  } catch (err) {
    if (err instanceof MigrationError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("Migration upload error:", err);
    return NextResponse.json({ error: "The file could not be read." }, { status: 500 });
  }
}
