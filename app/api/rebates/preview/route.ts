// app/api/rebates/preview/route.ts
// POST: the rebate an order line is expected to earn (the "expected rebate" hint on
// sales / purchase order lines). Same rules as at posting: one rebate per line, most
// specific first. Categories, standard price and currency are filled in here when the
// caller doesn't send them.

import { NextResponse } from "next/server";
import { z } from "zod";

import { pool } from "@/lib/db";
import { actor, apiError } from "@/app/api/rebates/_shared";
import { RebateError } from "@/lib/services/rebates/rebate.service";
import { findEligibleRebates } from "@/lib/services/rebates/rebate-eligibility.service";
import { calculateRebates } from "@/lib/services/rebates/rebate-calculation.service";

const schema = z.object({
  partyId: z.uuid(),
  rebateType: z.enum(["SALES", "PURCHASE"]),
  postingDate: z.iso.date(),
  itemId: z.uuid(),
  uomId: z.uuid().nullable().optional(),
  categoryIds: z.array(z.uuid()).optional(),
  quantity: z.number().positive(),
  netUnitPrice: z.number().nonnegative(),
  standardUnitPrice: z.number().nonnegative().optional(),
  currencyId: z.uuid().nullable().optional(),
});

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export async function POST(req: Request) {
  try {
    const { companyId } = await actor();
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) throw new RebateError(parsed.error.message, 422);
    const input = parsed.data;

    const c = await pool.connect();
    try {
      const party = await c.query(
        `SELECT id FROM parties WHERE id = $1 AND company_id = $2 AND ${input.rebateType === "SALES" ? "is_customer" : "is_supplier"} = true`,
        [input.partyId, companyId],
      );
      if (!party.rowCount) throw new RebateError("Party not eligible", 404);

      const item = await c.query<{ j: Record<string, unknown> }>(`SELECT to_jsonb(i) AS j FROM items i WHERE i.id = $1 AND i.company_id = $2`, [
        input.itemId,
        companyId,
      ]);
      const j = item.rows[0]?.j;
      if (!j) throw new RebateError("Item not found", 404);

      let currencyId = input.currencyId || "";
      if (!currencyId) {
        const base = await c.query<{ id: string }>(
          `SELECT currency_id::text AS id FROM company_currencies WHERE company_id = $1 AND is_base = true LIMIT 1`,
          [companyId],
        );
        currencyId = base.rows[0]?.id ?? "";
      }
      if (!currencyId) return NextResponse.json({ data: [] });

      const categoryIds =
        input.categoryIds ?? [j.category_id, j.sub_category_id, j.item_category_id].filter((v): v is string => typeof v === "string" && v.length > 0);
      const standardUnitPrice =
        input.standardUnitPrice ??
        (input.rebateType === "SALES" ? num(j.standard_sales_price) : num(j.standard_cost)) ??
        input.netUnitPrice;

      const ctx = {
        companyId,
        partyId: input.partyId,
        rebateType: input.rebateType,
        postingDate: input.postingDate,
        itemId: input.itemId,
        uomId: input.uomId ?? null,
        categoryIds,
        quantity: input.quantity,
        netUnitPrice: input.netUnitPrice,
        standardUnitPrice: standardUnitPrice || input.netUnitPrice,
        currencyId,
      };
      const rules = await findEligibleRebates(c, ctx);
      return NextResponse.json({ data: calculateRebates(ctx, rules) });
    } finally {
      c.release();
    }
  } catch (e) {
    return apiError(e);
  }
}
