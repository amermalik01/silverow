// app/api/setup/general/company/logo/route.ts

import { NextResponse } from "next/server";
import { UTApi } from "uploadthing/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { uploadThingKeyFromUrl } from "@/app/api/uploadthing/core";

/**
 * DELETE /api/setup/general/company/logo
 * Clears the company logo and removes the file from storage.
 * (Uploading goes through the UploadThing "companyLogoUploader" route.)
 */
export async function DELETE() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const previous = await pool.query<{ logo_url: string | null }>(
      `SELECT logo_url FROM companies WHERE id = $1`,
      [companyId],
    );

    await pool.query(
      `UPDATE companies SET logo_url = NULL, updated_at = NOW() WHERE id = $1`,
      [companyId],
    );

    const key = uploadThingKeyFromUrl(previous.rows[0]?.logo_url);
    if (key) {
      try {
        await new UTApi().deleteFiles(key);
      } catch (error) {
        console.error("Failed to delete company logo file:", error);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Company logo DELETE error:", error);
    return NextResponse.json(
      { error: "Failed to remove the company logo." },
      { status: 500 },
    );
  }
}
