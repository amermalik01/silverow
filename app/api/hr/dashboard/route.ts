// app/api/hr/dashboard/route.ts
// GET ?from=yyyy-MM-dd&to=yyyy-MM-dd: HR Dashboard figures for those dates (either may be left out).
// Whose figures come back follows the scope of hr_dashboard.view.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { HrDashboardService } from "@/lib/services/hr/hr-dashboard.service";

const querySchema = z
  .object({ from: z.iso.date().nullable(), to: z.iso.date().nullable() })
  .refine((q) => !q.from || !q.to || q.from <= q.to);

export const GET = withPermission("hr_dashboard.view", async (req, _context: unknown, auth) => {
  const search = new URL(req.url).searchParams;
  const parsed = querySchema.safeParse({ from: search.get("from") || null, to: search.get("to") || null });
  if (!parsed.success) {
    return NextResponse.json({ error: "Those dates aren't valid" }, { status: 400 });
  }

  try {
    return NextResponse.json({ data: await HrDashboardService.get(auth, parsed.data) });
  } catch (err) {
    console.error("[HR DASHBOARD]", err);
    return NextResponse.json({ error: "Could not load the HR dashboard" }, { status: 500 });
  }
});
