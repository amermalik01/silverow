// lib/migration/purchaseOrderLines.handler.ts
//
// Purchase Order › Import Items. Validates spreadsheet rows against the company's items,
// warehouses, locations and G/L accounts, then adds them to the order as new lines:
//
//   - only an open (not posted / completed / cancelled) order of the signed-in company
//   - codes are matched without regard to case; lookups are batched (one query per type)
//   - an empty Unit Cost takes the item's cost; an empty VAT Rate comes from VAT Posting Setup
//     (order's VAT business group × item / account product group)
//   - an empty Warehouse Code takes the order's warehouse, when it has one
//   - all lines are written in one transaction after the order's last line number, and the
//     order's subtotal / VAT / total are recalculated
//   - by default nothing is imported while any row has an error; `skip_invalid` imports the
//     valid rows only

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";

import {
  MigrationError,
  type MigrationContext,
  type MigrationHandler,
  type MigrationResult,
  type MigrationRow,
  type MigrationRowResult,
} from "./migration.types";
import { parsePurchaseOrderLineRow, type NormalizedPoLine } from "./parsePurchaseOrderLines";

type Db = Pick<PoolClient, "query">;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const NONE: { rows: Row[] } = { rows: [] };

/** What a valid row resolves to (also shown in the import preview). */
export type ResolvedPoLine = NormalizedPoLine & {
  item_id: string | null;
  item_name: string | null;
  gl_account_id: string | null;
  account_name: string | null;
  warehouse_id: string | null;
  warehouse_name: string | null;
  location_id: string | null;
  location_name: string | null;
  uom_id: string | null;
  unit_cost: number;
  unit_cost_source: "file" | "item";
  vat_percent: number;
  vat_source: "file" | "setup" | "none";
  original_amount: number;
  discount_amount: number;
  net_amount: number;
  vat_amount: number;
  gross_amount: number;
};

const LOCKED_STATUSES = ["posted", "completed", "cancelled", "closed", "invoiced"];
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const lower = (s?: string) => (s ?? "").trim().toLowerCase();

type Header = {
  id: string;
  status: string | null;
  is_posted: boolean | null;
  vat_business_posting_group_id: string | null;
  warehouse_id: string | null;
};

async function loadOrder(db: Db, context: MigrationContext, lock = false): Promise<Header> {
  if (!context.purchase_order_id) throw new MigrationError("Save the purchase order before importing lines.", 400);
  const { rows } = await db.query(
    `SELECT po.id, po.status::text AS status, po.is_posted, po.vat_business_posting_group_id,
            NULLIF(to_jsonb(po)->>'warehouse_id', '') AS warehouse_id
       FROM purchase_orders po
      WHERE po.id::text = $1 AND po.company_id = $2
      ${lock ? "FOR UPDATE" : ""}`,
    [context.purchase_order_id, context.company_id],
  );
  const header = rows[0] as Header | undefined;
  if (!header) throw new MigrationError("Purchase order not found.", 404);
  if (header.is_posted || LOCKED_STATUSES.includes(String(header.status ?? "").toLowerCase())) {
    throw new MigrationError(`Lines cannot be imported into a ${header.is_posted ? "posted" : String(header.status).toLowerCase()} purchase order.`, 409);
  }
  return header;
}

/** Everything the rows refer to, loaded in a handful of queries. */
async function loadReferences(db: Db, companyId: string, lines: NormalizedPoLine[], header: Header) {
  const itemCodes = [...new Set(lines.filter((l) => l.item_code).map((l) => lower(l.item_code)))];
  const accountCodes = [...new Set(lines.filter((l) => l.account_code).map((l) => lower(l.account_code)))];
  const warehouseCodes = [...new Set(lines.filter((l) => l.warehouse_code).map((l) => lower(l.warehouse_code)))];

  const [items, accounts, warehouses, vatRates]: { rows: Row[] }[] = await Promise.all([
    itemCodes.length
      ? db.query(
          `SELECT i.id, i.item_code, i.name, i.base_uom_id, i.vat_product_group_id,
                  COALESCE(to_jsonb(i)->>'status', '1') AS status,
                  COALESCE(
                    NULLIF(to_jsonb(i)->>'last_direct_cost', ''), NULLIF(to_jsonb(i)->>'last_purchase_cost', ''),
                    NULLIF(to_jsonb(i)->>'unit_cost', ''), NULLIF(to_jsonb(i)->>'standard_cost', ''),
                    NULLIF(to_jsonb(i)->>'cost_price', ''), NULLIF(to_jsonb(i)->>'purchase_price', ''), '0'
                  ) AS cost
             FROM items i
            WHERE i.company_id = $1 AND lower(i.item_code) = ANY($2::text[])`,
          [companyId, itemCodes],
        )
      : NONE,
    accountCodes.length
      ? db.query(
          `SELECT id, code, name, vat_rate_id FROM chart_of_accounts WHERE company_id = $1 AND lower(code) = ANY($2::text[])`,
          [companyId, accountCodes],
        )
      : NONE,
    db.query(
      `SELECT w.id, w.code, w.name FROM warehouses w
        WHERE w.company_id = $1 AND (lower(w.code) = ANY($2::text[]) OR w.id::text = $3)`,
      [companyId, warehouseCodes, header.warehouse_id ?? ""],
    ),
    db.query(`SELECT DISTINCT vat_rate::float8 AS vat_percent FROM vat_posting_setup WHERE company_id = $1`, [companyId]).catch(() => NONE),
  ]);

  const warehouseIds = warehouses.rows.map((w) => String(w.id));
  const locations: { rows: Row[] } = warehouseIds.length
    ? await db.query(
        `SELECT id, warehouse_id, code, title FROM warehouse_locations WHERE company_id = $1 AND warehouse_id = ANY($2::uuid[])`,
        [companyId, warehouseIds],
      )
    : NONE;

  // VAT % per product group for the order's VAT business group
  const productGroups = [
    ...new Set([...items.rows.map((i) => i.vat_product_group_id), ...accounts.rows.map((a) => a.vat_rate_id)].filter(Boolean).map(String)),
  ];
  const vatSetup: { rows: Row[] } = productGroups.length
    ? await db.query(
        `SELECT vat_product_group_id::text AS product_group, vat_rate::float8 AS vat_percent,
                vat_business_group_id::text AS business_group
           FROM vat_posting_setup
          WHERE company_id = $1 AND vat_product_group_id::text = ANY($2::text[])`,
        [companyId, productGroups],
      )
    : NONE;
  const vatFor = (productGroup: string | null): number | null => {
    if (!productGroup) return null;
    const rows = vatSetup.rows.filter((r) => r.product_group === String(productGroup));
    const exact = header.vat_business_posting_group_id ? rows.find((r) => r.business_group === String(header.vat_business_posting_group_id)) : undefined;
    const row = exact ?? (header.vat_business_posting_group_id ? undefined : rows[0]);
    return row ? Number(row.vat_percent) : null;
  };

  return {
    items: new Map(items.rows.map((i) => [lower(i.item_code), i])),
    accounts: new Map(accounts.rows.map((a) => [lower(a.code), a])),
    warehouses: new Map(warehouses.rows.map((w) => [lower(w.code), w])),
    defaultWarehouse: header.warehouse_id ? warehouses.rows.find((w) => String(w.id) === String(header.warehouse_id)) ?? null : null,
    locations: locations.rows,
    allowedVat: vatRates.rows.map((r) => Number(r.vat_percent)),
    vatFor,
  };
}

/** Validates and resolves every row. Row numbers are the Excel rows (`__row`). */
async function resolveRows(db: Db, rows: MigrationRow[], context: MigrationContext, header: Header) {
  const parsed = rows.map((row, i) => parsePurchaseOrderLineRow(row, Number(row.__row) || i + 2));
  const refs = await loadReferences(db, context.company_id, parsed.filter((p) => p.normalized).map((p) => p.normalized!), header);

  return parsed.map((p): MigrationRowResult => {
    if (!p.normalized) return { row: p.rowNumber, success: false, errors: p.errors };
    const n = p.normalized;
    const errors: string[] = [];
    const out: Partial<ResolvedPoLine> = { ...n };

    let productGroup: string | null = null;

    if (n.line_type === "ITEM") {
      const item = refs.items.get(lower(n.item_code));
      if (!item) errors.push(`Item '${n.item_code}' was not found.`);
      else {
        if (["0", "inactive", "false", "blocked"].includes(String(item.status).toLowerCase())) errors.push(`Item '${item.item_code}' is inactive.`);
        out.item_id = String(item.id);
        out.item_name = String(item.name ?? "");
        out.item_code = String(item.item_code);
        out.uom_id = item.base_uom_id ?? null;
        productGroup = item.vat_product_group_id ?? null;
        if (n.unit_cost === undefined) {
          out.unit_cost = r2(Number(item.cost) || 0);
          out.unit_cost_source = "item";
        }
      }

      const warehouse = n.warehouse_code ? refs.warehouses.get(lower(n.warehouse_code)) : refs.defaultWarehouse;
      if (!warehouse) errors.push(n.warehouse_code ? `Warehouse '${n.warehouse_code}' was not found.` : "Warehouse Code is required (the order has no default warehouse).");
      else {
        out.warehouse_id = String(warehouse.id);
        out.warehouse_name = String(warehouse.name ?? warehouse.code);
        out.warehouse_code = String(warehouse.code);
        if (n.location_code) {
          const loc = refs.locations.find(
            (l) => String(l.warehouse_id) === String(warehouse.id) && (lower(l.code) === lower(n.location_code) || lower(l.title) === lower(n.location_code)),
          );
          if (!loc) errors.push(`Location '${n.location_code}' was not found in warehouse ${warehouse.code}.`);
          else {
            out.location_id = String(loc.id);
            out.location_name = String(loc.title ?? loc.code);
          }
        }
      }
    } else {
      const account = refs.accounts.get(lower(n.account_code));
      if (!account) errors.push(`G/L Account '${n.account_code}' was not found.`);
      else {
        out.gl_account_id = String(account.id);
        out.account_name = String(account.name ?? "");
        out.account_code = String(account.code);
        productGroup = account.vat_rate_id ?? null;
      }
      if (n.unit_cost === undefined) errors.push("Unit Cost is required for G/L Account lines.");
      if (n.location_code) errors.push("Location Code applies to ITEM lines only.");
    }

    if (n.unit_cost !== undefined) {
      out.unit_cost = r2(n.unit_cost);
      out.unit_cost_source = "file";
    }

    // VAT: from the file (must be a configured rate), else from VAT Posting Setup
    if (n.vat_rate !== undefined) {
      if (refs.allowedVat.length && !refs.allowedVat.some((v) => Math.abs(v - n.vat_rate!) < 0.001)) {
        errors.push(`VAT Rate ${n.vat_rate}% is not set up. Use one of: ${[...new Set(refs.allowedVat)].sort((a, b) => a - b).join("%, ")}%.`);
      }
      out.vat_percent = n.vat_rate;
      out.vat_source = "file";
    } else {
      const v = refs.vatFor(productGroup);
      out.vat_percent = v ?? 0;
      out.vat_source = v === null ? "none" : "setup";
    }

    const original = r2(n.quantity * (out.unit_cost ?? 0));
    const discount = n.discount_type === "PERCENT" ? r2((original * n.discount_value) / 100) : r2(n.discount_value);
    if (n.discount_type === "FIXED" && discount > original + 0.005) errors.push(`The discount (${discount.toFixed(2)}) is more than the line amount (${original.toFixed(2)}).`);
    const net = r2(Math.max(0, original - discount));
    const vatAmount = r2((net * (out.vat_percent ?? 0)) / 100);
    Object.assign(out, {
      description: n.description || out.item_name || out.account_name || "",
      original_amount: original,
      discount_amount: discount,
      net_amount: net,
      vat_amount: vatAmount,
      gross_amount: r2(net + vatAmount),
    });

    return { row: p.rowNumber, success: errors.length === 0, errors, data: out };
  });
}

let locationColumn: Promise<boolean> | null = null;
/** purchase_order_lines.warehouse_location_id exists on current databases; checked once. */
function hasLocationColumn(): Promise<boolean> {
  locationColumn ??= pool
    .query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'purchase_order_lines' AND column_name = 'warehouse_location_id' LIMIT 1`)
    .then((r) => (r.rowCount ?? 0) > 0)
    .catch(() => false);
  return locationColumn;
}

export const purchaseOrderLinesHandler: MigrationHandler = {
  async validate(rows, context): Promise<MigrationRowResult[]> {
    const header = await loadOrder(pool, context);
    return resolveRows(pool, rows, context, header);
  },

  async execute(rows: MigrationRow[], context: MigrationContext): Promise<MigrationResult> {
    const withLocation = await hasLocationColumn();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const header = await loadOrder(client, context, true);
      const results = await resolveRows(client, rows, context, header);
      const invalid = results.filter((r) => !r.success);

      if (invalid.length && !context.skip_invalid) {
        await client.query("ROLLBACK");
        return { total: rows.length, success: 0, failed: invalid.length, rows: results };
      }

      // Next line numbers after every line the order has had (deleted ones included)
      const max = await client.query(`SELECT COALESCE(MAX(line_no), 0)::int AS max FROM purchase_order_lines WHERE purchase_order_id = $1`, [header.id]);
      let lineNo = Math.ceil((Number(max.rows[0]?.max ?? 0) + 1) / 10000) * 10000;

      let imported = 0;
      for (const r of results) {
        if (!r.success) continue;
        const l = r.data as ResolvedPoLine;
        await client.query(
          `INSERT INTO purchase_order_lines (
             company_id, purchase_order_id, line_no, line_type, item_id, gl_account_id, description,
             warehouse_id, uom_id, quantity, received_quantity, unit_cost,
             discount_type, discount_value, discount_amount, vat_percent, vat_amount, net_amount, gross_amount,
             ${withLocation ? "warehouse_location_id," : ""} is_deleted, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$13,$14,$15,$16,$17,$18,${withLocation ? "$19," : ""} false, NOW())`,
          [
            context.company_id,
            header.id,
            lineNo,
            l.line_type,
            l.item_id,
            l.gl_account_id,
            l.description || null,
            l.line_type === "ITEM" ? l.warehouse_id : null,
            l.uom_id,
            l.quantity,
            l.unit_cost,
            l.discount_type,
            l.discount_value,
            l.discount_amount,
            l.vat_percent,
            l.vat_amount,
            l.net_amount,
            l.gross_amount,
            ...(withLocation ? [l.location_id] : []),
          ],
        );
        lineNo += 10000;
        imported += 1;
      }

      // Order totals from its lines
      await client.query(
        `UPDATE purchase_orders po SET
           subtotal = t.net, tax_amount = t.vat, total_amount = t.gross, updated_at = NOW()
          FROM (SELECT COALESCE(SUM(net_amount), 0) AS net, COALESCE(SUM(vat_amount), 0) AS vat, COALESCE(SUM(gross_amount), 0) AS gross
                  FROM purchase_order_lines WHERE purchase_order_id = $1 AND is_deleted = false) t
         WHERE po.id = $1`,
        [header.id],
      );

      await client.query("COMMIT");
      return { total: rows.length, success: imported, failed: invalid.length, rows: results };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  },
};
