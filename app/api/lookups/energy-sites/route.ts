// app/api/lookups/energy-sites/route.ts
//
// Active energy sites for the Energy Site lookup modal (e.g. on purchase order lines).
// GET ?q=&page=&limit=  ->  { data, pagination: { total, totalPages, page, limit } }

import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("q") || searchParams.get("search") || "").trim();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get("limit") || "10", 10) || 10));
    const offset = (page - 1) * limit;

    const values: (string | number)[] = [companyId];
    // client_site_no is read through jsonb so the lookup also works before that column exists
    const clientNo = `(to_jsonb(s)->>'client_site_no')`;
    const siteName = `(to_jsonb(s)->>'site_name')`;
    let where = `WHERE s.company_id = $1 AND s.deleted_at IS NULL AND s.status = 1`;

    if (search) {
      values.push(`%${search}%`);
      const p = `$${values.length}`;
      where += `
        AND (
          s.site_no ILIKE ${p}
          OR ${clientNo} ILIKE ${p}
          OR ${siteName} ILIKE ${p}
          OR s.gsp_uk ILIKE ${p}
          OR s.distributor_network_operator ILIKE ${p}
          OR EXISTS (
            SELECT 1 FROM energy_site_meters m
             WHERE m.company_id = s.company_id AND m.site_id = s.id AND m.mpan_no ILIKE ${p}
          )
        )`;
    }

    const countResult = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM energy_sites s ${where}`,
      values,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);

    const result = await pool.query(
      `SELECT
         s.id,
         s.site_no,
         ${clientNo} AS client_site_no,
         ${siteName} AS site_name,
         s.gsp_uk,
         s.distributor_network_operator,
         s.connection_size_approved,
         s.connection_unit,
         (SELECT m.mpan_no FROM energy_site_meters m
           WHERE m.company_id = s.company_id AND m.site_id = s.id
           ORDER BY m.position LIMIT 1) AS mpan_no
       FROM energy_sites s
       ${where}
       ORDER BY s.site_no ASC NULLS LAST, s.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );

    return NextResponse.json({
      data: result.rows.map((r) => ({
        id: String(r.id),
        site_no: r.site_no ? String(r.site_no) : "",
        client_site_no: r.client_site_no ? String(r.client_site_no) : "",
        site_name: r.site_name ? String(r.site_name) : "",
        gsp_uk: r.gsp_uk ? String(r.gsp_uk) : "",
        distributor_network_operator: r.distributor_network_operator ? String(r.distributor_network_operator) : "",
        mpan_no: r.mpan_no ? String(r.mpan_no) : "",
        connection_size_approved: r.connection_size_approved === null ? null : Number(r.connection_size_approved),
        connection_unit: r.connection_unit ? String(r.connection_unit) : "",
      })),
      pagination: {
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        page,
        limit,
      },
    });
  } catch (error) {
    console.error("Energy site lookup error:", error);
    return NextResponse.json({ error: "Failed to load energy sites." }, { status: 500 });
  }
}
