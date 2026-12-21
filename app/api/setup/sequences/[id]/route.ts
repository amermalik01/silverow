// app/api/setup/sequences/[id]/route.ts
//
// PUT { display_name, prefix, padding, next_number? } → updates one of the signed-in
// company's own number series. Company admins only. A series of another company
// answers 404, the same as one that does not exist.

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { SequenceError, SequenceService } from "@/lib/services/setup/sequence.service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const VALID_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{1,18})$/i;

export const PUT = withPermission("admin", async (req, context: Context, auth) => {
  try {
    const { id } = await context.params;
    if (!VALID_ID.test(id)) return NextResponse.json({ error: "Module code not found." }, { status: 404 });

    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request body." }, { status: 400 });

    const row = await SequenceService.update(auth.companyId, id, body);
    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof SequenceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Sequences PUT error:", error);
    return NextResponse.json({ error: "Could not update the module code." }, { status: 500 });
  }
});
