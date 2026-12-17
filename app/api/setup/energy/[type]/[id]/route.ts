// app/api/setup/energy/[type]/[id]/route.ts
//
// PUT { name }: rename (sites using the old name are moved to the new one)
// DELETE: remove from the list (sites keep the text they already have)

import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import {
  ENERGY_LIST_TYPES,
  ensureEnergySetupTables,
  isEnergyListType,
} from "@/lib/services/energy/setup-lists";

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function PUT(req: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { type, id } = await params;
  if (!isEnergyListType(type) || !isUuid(id)) {
    return NextResponse.json({ error: "Record not found." }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  const name = String(body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "Please enter a name." }, { status: 400 });
  if (name.length > 150) return NextResponse.json({ error: "Name can be at most 150 characters." }, { status: 400 });

  await ensureEnergySetupTables();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{ name: string }>(
      `SELECT name FROM energy_setup_lists WHERE id = $1 AND company_id = $2 AND list_type = $3 FOR UPDATE`,
      [id, companyId, type],
    );
    if (!current.rows[0]) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Record not found." }, { status: 404 });
    }
    const oldName = current.rows[0].name;

    const result = await client.query(
      `UPDATE energy_setup_lists SET name = $1, updated_at = now()
        WHERE id = $2 AND company_id = $3
        RETURNING id, name, list_type, created_at, updated_at`,
      [name, id, companyId],
    );

    // Sites store the name as text: keep them on the renamed entry
    if (oldName !== name) {
      const column = ENERGY_LIST_TYPES[type].siteColumn;
      await client.query(
        `UPDATE energy_sites SET ${column} = $1, updated_at = now()
          WHERE company_id = $2 AND ${column} = $3`,
        [name, companyId, oldName],
      );
    }

    await client.query("COMMIT");
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: `"${name}" is already in ${ENERGY_LIST_TYPES[type].label} list.` },
        { status: 409 },
      );
    }
    console.error("Energy setup list PUT error:", error);
    return NextResponse.json({ error: "Could not update the record." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { type, id } = await params;
  if (!isEnergyListType(type) || !isUuid(id)) {
    return NextResponse.json({ error: "Record not found." }, { status: 404 });
  }

  try {
    await ensureEnergySetupTables();
    const result = await pool.query(
      `DELETE FROM energy_setup_lists WHERE id = $1 AND company_id = $2 AND list_type = $3 RETURNING id`,
      [id, companyId, type],
    );
    if (!result.rows[0]) return NextResponse.json({ error: "Record not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Energy setup list DELETE error:", error);
    return NextResponse.json({ error: "Could not delete the record." }, { status: 500 });
  }
}
