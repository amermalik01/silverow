// app/api/setup/energy/[type]/route.ts
//
// Energy setup lists: type = gsp | dno | segments
// GET  -> rows (id, name, ...) for Setup › Energy and the site form dropdowns
// POST { name } -> the new row

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import {
  ENERGY_LIST_TYPES,
  ensureEnergySetupTables,
  isEnergyListType,
  seedEnergyList,
} from "@/lib/services/energy/setup-lists";

export const dynamic = "force-dynamic";

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";

export async function GET(req: Request, { params }: { params: Promise<{ type: string }> }) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { type } = await params;
  if (!isEnergyListType(type)) return NextResponse.json({ error: "Unknown energy setup list." }, { status: 404 });

  try {
    await ensureEnergySetupTables();
    await seedEnergyList(companyId, type);
    const search = (new URL(req.url).searchParams.get("search") || "").trim();
    const values: string[] = [companyId, type];
    let where = "company_id = $1 AND list_type = $2";
    if (search) {
      values.push(`%${search}%`);
      where += ` AND name ILIKE $3`;
    }
    const result = await pool.query(
      `SELECT id, name, list_type, created_at, updated_at
         FROM energy_setup_lists
        WHERE ${where}
        ORDER BY lower(name)`,
      values,
    );
    return NextResponse.json(result.rows, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Energy setup list GET error:", error);
    return NextResponse.json({ error: "Could not load the list." }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ type: string }> }) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { type } = await params;
  if (!isEnergyListType(type)) return NextResponse.json({ error: "Unknown energy setup list." }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  const name = String(body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "Please enter a name." }, { status: 400 });
  if (name.length > 150) return NextResponse.json({ error: "Name can be at most 150 characters." }, { status: 400 });

  try {
    await ensureEnergySetupTables();
    const result = await pool.query(
      `INSERT INTO energy_setup_lists (company_id, list_type, name)
       VALUES ($1, $2, $3)
       RETURNING id, name, list_type, created_at, updated_at`,
      [companyId, type, name],
    );
    return NextResponse.json(result.rows[0], { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: `"${name}" is already in ${ENERGY_LIST_TYPES[type].label} list.` },
        { status: 409 },
      );
    }
    console.error("Energy setup list POST error:", error);
    return NextResponse.json({ error: "Could not save the record." }, { status: 500 });
  }
}
