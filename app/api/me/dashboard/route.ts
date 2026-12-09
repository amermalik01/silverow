// app/api/me/dashboard/route.ts
// The signed-in person's own dashboard layout (which widgets, in what order)
// and their personal notes.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { authorize } from "@/lib/auth/authorize";
import { pool } from "@/lib/db";
import { ensureDashboardSetup } from "@/lib/services/dashboard/dashboard-setup";

const layoutSchema = z.object({
  widgets: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        visible: z.boolean(),
        size: z.enum(["sm", "md", "lg"]).optional(),
      }),
    )
    .max(40),
  notes: z.string().max(5000).optional(),
});

export async function GET() {
  try {
    await ensureDashboardSetup();

    const auth = await authorize("signed-in");
    if (!auth.ok) return auth.response;

    const res = await pool.query<{ widgets: unknown; notes: string | null }>(
      `SELECT widgets, notes FROM user_dashboard_preferences WHERE user_id = $1 AND company_id = $2`,
      [auth.ctx.userId, auth.ctx.companyId],
    );

    return NextResponse.json(
      { widgets: res.rows[0]?.widgets ?? null, notes: res.rows[0]?.notes ?? "" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load your dashboard layout" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    await ensureDashboardSetup();

    const auth = await authorize("signed-in");
    if (!auth.ok) return auth.response;

    const parsed = layoutSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid dashboard layout" }, { status: 400 });
    }

    await pool.query(
      `
      INSERT INTO user_dashboard_preferences (user_id, company_id, widgets, notes, updated_at)
      VALUES ($1, $2, $3::jsonb, $4, now())
      ON CONFLICT (user_id, company_id)
      DO UPDATE SET widgets = EXCLUDED.widgets,
                    notes = COALESCE($4, user_dashboard_preferences.notes),
                    updated_at = now()
      `,
      [auth.ctx.userId, auth.ctx.companyId, JSON.stringify(parsed.data.widgets), parsed.data.notes ?? null],
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to save your dashboard layout" }, { status: 500 });
  }
}
