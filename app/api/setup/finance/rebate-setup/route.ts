// app/api/setup/finance/rebate-setup/route.ts
// Setup › Finance › Global Finance Setup › Rebates: accrue at invoice posting + the four rebate G/L accounts.
// Company admins only (like the rest of Finance Setup).

import { NextResponse } from "next/server";

import { withPermission } from "@/lib/auth/authorize";
import { RebateError } from "@/lib/services/rebates/rebate.service";
import { loadRebateSetup, saveRebateSetup } from "@/lib/services/rebates/rebate-setup.service";

export const dynamic = "force-dynamic";

const fail = (error: unknown) => {
  if (error instanceof RebateError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("Rebate setup error:", error);
  return NextResponse.json({ error: "Could not load or save the rebate setup." }, { status: 500 });
};

export const GET = withPermission("admin", async (_req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await loadRebateSetup(auth.companyId) });
  } catch (error) {
    return fail(error);
  }
});

export const PUT = withPermission("admin", async (req, _context: unknown, auth) => {
  try {
    return NextResponse.json({ data: await saveRebateSetup(auth.companyId, await req.json().catch(() => null), auth.userId) });
  } catch (error) {
    return fail(error);
  }
});
