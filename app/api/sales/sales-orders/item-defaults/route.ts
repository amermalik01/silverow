// app/api/sales/sales-orders/item-defaults/route.ts
//
// POST { customer_id, posting_date, vat_business_group_id, items: [{ item_id, vat_product_group_id }] }
//   → { data: { [item_id]: { warehouse, unit_cost, vat_percent } } }   (unit_cost = the unit price)
// Everything a new item line needs, for all selected items, in one request
// (replaces default-warehouse + resolve-price + vat-posting-setup per item).

import { NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";
import { salesItemDefaults } from "@/lib/services/purchase-orders/po-pricing.service";

export async function POST(req: Request) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  try {
    const body = (await req.json().catch(() => ({}))) as {
      customer_id?: string;
      posting_date?: string;
      vat_business_group_id?: string;
      items?: { item_id?: string; vat_product_group_id?: string | null }[];
    };
    const data = await salesItemDefaults(companyId, {
      customerId: body.customer_id,
      postingDate: body.posting_date,
      vatBusinessGroupId: body.vat_business_group_id,
      items: (Array.isArray(body.items) ? body.items : []).map((i) => ({
        item_id: String(i?.item_id ?? ""),
        vat_product_group_id: i?.vat_product_group_id ? String(i.vat_product_group_id) : null,
      })),
    });
    return NextResponse.json({ data });
  } catch (err) {
    console.error("Sales item defaults error:", err);
    return NextResponse.json({ error: "Failed to load the item defaults" }, { status: 500 });
  }
}
