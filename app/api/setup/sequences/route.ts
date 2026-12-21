// app/api/setup/sequences/route.ts
//
// GET → the signed-in company's own module codes (number series).
// Missing default series are created for the company first (from ref_modules).

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SequenceService } from "@/lib/services/setup/sequence.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = withPermission("signed-in", async (_req, _context: unknown, auth) => {
  try {
    const rows = await SequenceService.list(auth.companyId);
    return NextResponse.json(rows, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Sequences GET error:", error);
    return NextResponse.json({ error: "Could not load the module codes." }, { status: 500 });
  }
});
