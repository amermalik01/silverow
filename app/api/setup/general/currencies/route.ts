// app/api/setup/general/currencies/route.ts
// The currency list (reference data). Signed-in users only.

import { NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";

export async function GET() {
  const auth = await authorize("signed-in");
  if (!auth.ok) return auth.response;

  const result = await pool.query(`
    SELECT id, code, name, symbol
    FROM currencies
    WHERE status = 1
    ORDER BY name
  `);

  return NextResponse.json(result.rows);
}
