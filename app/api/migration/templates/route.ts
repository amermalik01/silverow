// app/api/migration/templates/route.ts
//
// GET → purchase_order_lines_template.xlsx
//   Sheet "PO Lines"    the columns to fill (with two example rows)
//   Sheet "Reference"   the company's warehouses with their location codes, and the VAT rates set up
//   Sheet "Instructions" what each column means
// (Excel drop-downs are not written: the xlsx library used here does not support them.)

import * as XLSX from "xlsx";
import { NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const [warehouses, vat] = await Promise.all([
      pool
        .query(
          `SELECT w.code AS warehouse_code, w.name AS warehouse_name, wl.code AS location_code, wl.title AS location_name
             FROM warehouses w
             LEFT JOIN warehouse_locations wl ON wl.warehouse_id = w.id AND wl.company_id = w.company_id
            WHERE w.company_id = $1 AND COALESCE(w.status, 1) = 1
            ORDER BY w.code, wl.code NULLS LAST, wl.title`,
          [companyId],
        )
        .catch(() => ({ rows: [] as Record<string, unknown>[] })),
      pool
        .query(`SELECT DISTINCT vat_rate::float8 AS vat FROM vat_posting_setup WHERE company_id = $1 ORDER BY 1`, [companyId])
        .catch(() => ({ rows: [] as Record<string, unknown>[] })),
    ]);

    const firstWarehouse = String(warehouses.rows[0]?.warehouse_code ?? "MAIN");
    const firstLocation = String(warehouses.rows.find((r) => r.warehouse_code === firstWarehouse && r.location_code)?.location_code ?? "");
    const vatRates = vat.rows.map((r) => Number(r.vat));

    const lines = XLSX.utils.json_to_sheet([
      {
        "Line Type": "ITEM",
        "Item Code": "ITEM001",
        "G/L Account Code": "",
        Description: "",
        Quantity: 10,
        "Unit Cost": 45.5,
        "Warehouse Code": firstWarehouse,
        "Location Code": firstLocation,
        "Discount Type": "PERCENT",
        "Discount Value": 5,
        "VAT Rate (%)": "",
      },
      {
        "Line Type": "GL_ACCOUNT",
        "Item Code": "",
        "G/L Account Code": "6000",
        Description: "Shipping & Freight",
        Quantity: 1,
        "Unit Cost": 120,
        "Warehouse Code": "",
        "Location Code": "",
        "Discount Type": "FIXED",
        "Discount Value": 0,
        "VAT Rate (%)": vatRates.includes(20) ? 20 : (vatRates[0] ?? ""),
      },
    ]);
    lines["!cols"] = [14, 16, 18, 32, 10, 12, 16, 16, 14, 14, 12].map((wch) => ({ wch }));

    const reference = XLSX.utils.aoa_to_sheet([
      ["Warehouse Code", "Warehouse", "Location Code", "Location"],
      ...warehouses.rows.map((r) => [r.warehouse_code ?? "", r.warehouse_name ?? "", r.location_code ?? "", r.location_name ?? ""]),
      [],
      ["VAT Rates set up (%)"],
      ...vatRates.map((v) => [v]),
    ]);
    reference["!cols"] = [{ wch: 16 }, { wch: 28 }, { wch: 16 }, { wch: 28 }];

    const instructions = XLSX.utils.aoa_to_sheet([
      ["Column", "Required", "Notes"],
      ["Line Type", "No", "ITEM or GL_ACCOUNT. Empty = ITEM when an Item Code is given."],
      ["Item Code", "ITEM lines", "The item's code (not case sensitive)."],
      ["G/L Account Code", "G/L lines", "The account code from the Chart of Accounts."],
      ["Description", "No", "Empty = the item / account name."],
      ["Quantity", "No", "More than 0. Empty = 1."],
      ["Unit Cost", "G/L lines", "Empty on an ITEM line = the item's cost."],
      ["Warehouse Code", "ITEM lines", "See the Reference sheet. Empty = the order's warehouse, if it has one."],
      ["Location Code", "No", "A location of that warehouse (code or name)."],
      ["Discount Type", "No", "PERCENT (default) or FIXED."],
      ["Discount Value", "No", "Percent (0–100) or a fixed amount for the line."],
      ["VAT Rate (%)", "No", "Must be a rate set up in VAT Posting Setup. Empty = worked out from the order's VAT group and the item / account."],
      [],
      ["Lines are added after the order's existing lines. Nothing is imported while any row has an error, unless you choose to import the valid rows only."],
    ]);
    instructions["!cols"] = [{ wch: 18 }, { wch: 12 }, { wch: 90 }];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, lines, "PO Lines");
    XLSX.utils.book_append_sheet(workbook, reference, "Reference");
    XLSX.utils.book_append_sheet(workbook, instructions, "Instructions");

    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
    return new Response(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="purchase_order_lines_template.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Failed to generate the PO lines template:", err);
    return NextResponse.json({ error: "The template could not be created." }, { status: 500 });
  }
}
