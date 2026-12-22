// app/api/lookups/warehouses/route.ts
//
// Warehouse lookup (Select Warehouse modal, warehouse lists on documents).
// With ?itemId= the stock columns are that item's stock; without it, all items.
// Stock figures come from lib/services/inventory/stock-position.service.ts:
//   total_stock     = on hand in the stock ledger
//   allocated_stock = outstanding sales-order reservations + stock held by draft transfers
//   available_stock = total − allocated (not below zero)

import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { stockByWarehouse } from "@/lib/services/inventory/stock-position.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);

    const search = (searchParams.get("q") || searchParams.get("search") || "").trim();
    const code = searchParams.get("code")?.trim() || "";
    const name = searchParams.get("name")?.trim() || "";
    const type = searchParams.get("type")?.trim() || "";
    const itemId = searchParams.get("itemId")?.trim() || searchParams.get("item_id")?.trim() || "";

    if (itemId && !UUID.test(itemId)) {
      return NextResponse.json({ error: "itemId is not valid." }, { status: 400 });
    }

    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get("limit") || "10", 10)));
    const offset = (page - 1) * limit;

    const values: (string | number)[] = [companyId];
    let where = `
      WHERE w.company_id = $1
        AND w.status = 1
    `;

    if (search) {
      values.push(`%${search}%`);
      where += `
        AND (
          w.code ILIKE $${values.length}
          OR w.name ILIKE $${values.length}
          OR wl.title ILIKE $${values.length}
        )
      `;
    }
    if (code) {
      values.push(`%${code}%`);
      where += ` AND w.code ILIKE $${values.length}`;
    }
    if (name) {
      values.push(`%${name}%`);
      where += ` AND w.name ILIKE $${values.length}`;
    }
    if (type) {
      values.push(type);
      where += ` AND w.type = $${values.length}`;
    }

    values.push(limit);
    const limitIdx = values.length;
    values.push(offset);
    const offsetIdx = values.length;

    const result = await pool.query(
      `
      SELECT
        w.id,
        w.code,
        w.name,
        w.type,
        w.status,
        wl.title AS primary_location_name,
        COUNT(*) OVER() AS total_count
      FROM warehouses w
      LEFT JOIN warehouse_locations wl ON wl.id = w.primary_location_id
      ${where}
      ORDER BY w.code ASC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
      `,
      values,
    );

    const ids = result.rows.map((r) => String(r.id));
    const stock = ids.length ? await stockByWarehouse(companyId, { itemId: itemId || null, warehouseIds: ids }) : new Map();

    const data = result.rows.map((r) => {
      const s = stock.get(String(r.id));
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        type: r.type,
        status: r.status,
        primary_location_name: r.primary_location_name,
        total_stock: s?.on_hand ?? 0,
        allocated_stock: s?.allocated ?? 0,
        available_stock: s?.available ?? 0,
        sales_reserved_stock: s?.sales_reserved ?? 0,
        transfer_held_stock: s?.transfer_held ?? 0,
      };
    });

    const total = result.rows.length > 0 ? parseInt(result.rows[0].total_count, 10) : 0;

    return NextResponse.json({
      data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error("Error loading warehouses lookup:", err);
    return NextResponse.json({ error: "Failed to load warehouses" }, { status: 500 });
  }
}
