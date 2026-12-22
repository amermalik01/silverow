// app/api/inventory/items/dashboard/route.ts

import { NextRequest, NextResponse } from "next/server";
import { withItemPermission } from "@/lib/services/inventory/item-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/inventory/items/dashboard?from=yyyy-MM-dd&to=yyyy-MM-dd
 *
 * Items dashboard:
 *   - KPIs: total / active items (vs. start of period), stock value on hand,
 *     low-stock and out-of-stock inventory items
 *   - items by category, monthly stock movements (in / out quantity)
 *   - recent items, items at or below their reorder point
 *
 * Stock on hand = remaining quantity / value of non-cancelled inbound
 * inventory ledger layers (same basis as the item stock cards).
 */

const isDate = (value: string | null): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));

const ymd = (date: Date) => date.toISOString().slice(0, 10);
const toNumber = (value: unknown) => Number(value) || 0;

async function safe<T>(label: string, run: () => Promise<T>, fallback: T) {
  try {
    return await run();
  } catch (error) {
    console.error(`Items dashboard [${label}] failed:`, error);
    return fallback;
  }
}

const pctChange = (current: number, previous: number): number | null => {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
};

/* On-hand stock per item */
const STOCK_CTE = `
  stock AS (
    SELECT
      ile.item_id,
      SUM(ile.remaining_quantity) AS qty,
      SUM(COALESCE(ile.remaining_value, ile.remaining_quantity * ile.unit_cost, 0)) AS value
    FROM inventory_ledger_entries ile
    WHERE ile.company_id = $1
      AND ile.direction = 'IN'
      AND ile.status <> 'CANCELLED'
      AND ile.remaining_quantity > 0
    GROUP BY ile.item_id
  )
`;

/* Reorder point (column read via jsonb so a missing column cannot break the query) */
const REORDER = `COALESCE(NULLIF(to_jsonb(i)->>'reorder_qty', '')::numeric, 0)`;

async function handleGET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const search = req.nextUrl.searchParams;
    const today = new Date();
    const fromParam = search.get("from");
    const toParam = search.get("to");
    const from = isDate(fromParam) ? fromParam : `${today.getFullYear()}-01-01`;
    const to = isDate(toParam) ? toParam : ymd(today);

    /* ---------- Base currency ---------- */
    const currencyCode = await safe(
      "currency",
      async () => {
        const res = await pool.query<{ code: string }>(
          `
          SELECT c.code
          FROM company_currencies cc
          JOIN currencies c ON c.id = cc.currency_id
          WHERE cc.company_id = $1
          ORDER BY (to_jsonb(cc)->>'is_base')::boolean DESC NULLS LAST
          LIMIT 1
          `,
          [companyId],
        );
        return res.rows[0]?.code || "GBP";
      },
      "GBP",
    );

    /* ---------- Item counts ---------- */
    const counts = await safe(
      "counts",
      async () => {
        const res = await pool.query(
          `
          SELECT
            COUNT(*) FILTER (WHERE i.created_at::date <= $3::date) AS total,
            COUNT(*) FILTER (WHERE i.created_at::date < $2::date) AS total_at_start,
            COUNT(*) FILTER (WHERE i.created_at::date <= $3::date AND i.status = 1) AS active,
            COUNT(*) FILTER (WHERE i.created_at::date < $2::date AND i.status = 1) AS active_at_start,
            COUNT(*) FILTER (WHERE i.created_at::date BETWEEN $2::date AND $3::date) AS new_in_period,
            COUNT(*) FILTER (WHERE i.item_type = 2) AS services
          FROM items i
          WHERE i.company_id = $1
            AND i.deleted_at IS NULL
          `,
          [companyId, from, to],
        );
        return res.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    );

    /* ---------- Stock value / low stock ---------- */
    const stock = await safe(
      "stock",
      async () => {
        const res = await pool.query(
          `
          WITH ${STOCK_CTE}
          SELECT
            COALESCE(SUM(s.value), 0) AS stock_value,
            COALESCE(SUM(s.qty), 0) AS stock_qty,
            COUNT(*) FILTER (WHERE COALESCE(s.qty, 0) > 0) AS in_stock,
            COUNT(*) FILTER (
              WHERE i.item_type = 1 AND COALESCE(s.qty, 0) <= 0
            ) AS out_of_stock,
            COUNT(*) FILTER (
              WHERE i.item_type = 1
                AND ${REORDER} > 0
                AND COALESCE(s.qty, 0) > 0
                AND COALESCE(s.qty, 0) <= ${REORDER}
            ) AS low_stock
          FROM items i
          LEFT JOIN stock s ON s.item_id = i.id
          WHERE i.company_id = $1
            AND i.deleted_at IS NULL
            AND i.status = 1
          `,
          [companyId],
        );
        return res.rows[0] ?? {};
      },
      {} as Record<string, unknown>,
    );

    /* ---------- Items by category ---------- */
    const categories = await safe(
      "categories",
      async () => {
        const res = await pool.query<{ name: string; value: string }>(
          `
          SELECT COALESCE(c.name, 'Uncategorised') AS name, COUNT(*) AS value
          FROM items i
          LEFT JOIN item_categories c ON c.id = i.category_id
          WHERE i.company_id = $1
            AND i.deleted_at IS NULL
            AND i.status = 1
          GROUP BY 1
          ORDER BY 2 DESC
          `,
          [companyId],
        );
        return res.rows.map((r) => ({ name: r.name, value: toNumber(r.value) }));
      },
      [] as { name: string; value: number }[],
    );

    /* ---------- Monthly stock movements (max 24 months) ---------- */
    const movements = await safe(
      "movements",
      async () => {
        const res = await pool.query<{ month: string; qty_in: string; qty_out: string }>(
          `
          WITH months AS (
            SELECT generate_series(
              GREATEST(date_trunc('month', $2::date), date_trunc('month', $3::date) - interval '23 months'),
              date_trunc('month', $3::date),
              interval '1 month'
            )::date AS m
          ),
          moves AS (
            SELECT
              date_trunc('month', ile.posting_date)::date AS m,
              SUM(ABS(ile.quantity)) FILTER (WHERE ile.direction = 'IN') AS qty_in,
              SUM(ABS(ile.quantity)) FILTER (WHERE ile.direction = 'OUT') AS qty_out
            FROM inventory_ledger_entries ile
            WHERE ile.company_id = $1
              AND ile.status <> 'CANCELLED'
              AND ile.posting_date::date BETWEEN $2::date AND $3::date
            GROUP BY 1
          )
          SELECT
            to_char(months.m, 'YYYY-MM') AS month,
            COALESCE(moves.qty_in, 0) AS qty_in,
            COALESCE(moves.qty_out, 0) AS qty_out
          FROM months
          LEFT JOIN moves ON moves.m = months.m
          ORDER BY months.m
          `,
          [companyId, from, to],
        );
        return res.rows.map((r) => ({
          month: r.month,
          in: toNumber(r.qty_in),
          out: toNumber(r.qty_out),
        }));
      },
      [] as { month: string; in: number; out: number }[],
    );

    /* ---------- Recent items ---------- */
    const recentItems = await safe(
      "recentItems",
      async () => {
        const res = await pool.query(
          `
          SELECT i.id, i.item_code, i.name, i.status, i.item_type, i.created_at,
                 c.name AS category
          FROM items i
          LEFT JOIN item_categories c ON c.id = i.category_id
          WHERE i.company_id = $1
            AND i.deleted_at IS NULL
          ORDER BY i.created_at DESC
          LIMIT 5
          `,
          [companyId],
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          code: r.item_code ? String(r.item_code) : null,
          name: String(r.name ?? ""),
          category: r.category ? String(r.category) : null,
          active: Number(r.status) === 1,
          isService: Number(r.item_type) === 2,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }));
      },
      [] as {
        id: string;
        code: string | null;
        name: string;
        category: string | null;
        active: boolean;
        isService: boolean;
        createdAt: string | null;
      }[],
    );

    /* ---------- Reorder list (at / below reorder point, or out of stock) ---------- */
    const reorderItems = await safe(
      "reorderItems",
      async () => {
        const res = await pool.query(
          `
          WITH ${STOCK_CTE}
          SELECT i.id, i.item_code, i.name,
                 COALESCE(s.qty, 0) AS on_hand,
                 ${REORDER} AS reorder_qty
          FROM items i
          LEFT JOIN stock s ON s.item_id = i.id
          WHERE i.company_id = $1
            AND i.deleted_at IS NULL
            AND i.status = 1
            AND i.item_type = 1
            AND ${REORDER} > 0
            AND COALESCE(s.qty, 0) <= ${REORDER}
          ORDER BY (COALESCE(s.qty, 0) - ${REORDER}) ASC, i.name
          LIMIT 6
          `,
          [companyId],
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          code: r.item_code ? String(r.item_code) : null,
          name: String(r.name ?? ""),
          onHand: toNumber(r.on_hand),
          reorderQty: toNumber(r.reorder_qty),
        }));
      },
      [] as { id: string; code: string | null; name: string; onHand: number; reorderQty: number }[],
    );

    const total = toNumber(counts.total);
    const active = toNumber(counts.active);

    return NextResponse.json(
      {
        period: { from, to },
        currencyCode,
        kpis: {
          total,
          totalChange: pctChange(total, toNumber(counts.total_at_start)),
          active,
          activeChange: pctChange(active, toNumber(counts.active_at_start)),
          newInPeriod: toNumber(counts.new_in_period),
          services: toNumber(counts.services),
          stockValue: toNumber(stock.stock_value),
          stockQty: toNumber(stock.stock_qty),
          inStock: toNumber(stock.in_stock),
          lowStock: toNumber(stock.low_stock),
          outOfStock: toNumber(stock.out_of_stock),
        },
        categories,
        movements,
        recentItems,
        reorderItems,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Items dashboard API error:", error);
    return NextResponse.json({ error: "Failed to load dashboard." }, { status: 500 });
  }
}

// Role permissions (Setup › Roles › Items), see lib/services/inventory/item-access.ts
export const GET = withItemPermission("view", handleGET);
