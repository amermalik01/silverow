// lib/services/data-migration/item-import.service.ts
// Data Migration → Items: one file with the item form's three tabs – General, Purchase and Sales –
// saved into the same `items` row the item form saves.
//
// Item Code works like the form's Auto box: type your own code, or leave it empty and the item gets
// the next number from the product number series (IT0018…). Each code is used once per company.
// The Purchase and Sales tabs find their item by its Item Name, so they work for auto-numbered items
// too; that is why each item needs its own name.
//
// All-or-nothing (see shared.ts). Importing the same file again is safe:
//   General  – matched on Item Code when it is filled in, otherwise on Item Name; updates that item
//   Purchase – updates the item's purchase unit and price
//   Sales    – updates the item's sales unit and prices
// Empty cells never wipe a value that is already saved.
// Supplier and customer price offers aren't imported here.

import type { PoolClient } from "pg";

import { ITEM_TYPES } from "@/lib/data-migration/catalog";
import { normalise } from "@/lib/import/check";
import { text } from "@/lib/import/values";
import {
  amount,
  oneOf,
  required,
  RowError,
  runAllOrNothing,
  SetupLookups,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const ITEM_IMPORT_TARGETS = ["items"] as const;
export type ItemImportTarget = (typeof ITEM_IMPORT_TARGETS)[number];

/** Tabs in the order they are saved: items first, then what points at them. */
const TABS = ["General", "Purchase", "Sales"] as const;
type Tab = (typeof TABS)[number];

const tabOf = (row: ImportRow): Tab | undefined => TABS.find((t) => normalise(t) === normalise(row.sheet));

interface ItemRef {
  id: string;
  code: string | null;
  baseUomId: string;
  standardSalesPrice: number | null;
}

interface ItemRow {
  id: string;
  item_code: string | null;
  base_uom_id: string;
  standard_sales_price: string | null;
}

const toRef = (r: ItemRow): ItemRef => ({
  id: r.id,
  code: r.item_code,
  baseUomId: r.base_uom_id,
  standardSalesPrice: r.standard_sales_price === null ? null : Number(r.standard_sales_price),
});

const key = (value: string) => value.trim().toUpperCase();

/** Lookups loaded once per import. */
class Lookups extends SetupLookups {
  private byName = new Map<string, ItemRef | null>();
  /** Item Names whose General row couldn't be saved in this run. */
  private failed = new Set<string>();
  private postingGroup?: string | null;

  /** A setup list matched by its code or its name. */
  private byCodeOrName(list: string, table: string, label: string, value: string, where: string): Promise<string> {
    return this.find(
      list,
      `SELECT id, name AS key FROM ${table} WHERE company_id = $1
       UNION ALL
       SELECT id, code AS key FROM ${table} WHERE company_id = $1 AND COALESCE(TRIM(code), '') <> ''`,
      [this.companyId],
      value,
      `${label} "${value}" isn't set up. ${where}`,
    );
  }

  unit(value: string, label: string): Promise<string> {
    return this.byCodeOrName("uoms", "uoms", label, value, "Pick one from the list, or add it in Setup › Inventory › Units of Measure.");
  }

  category(value: string): Promise<string> {
    return this.byCodeOrName("categories", "item_categories", "Category", value, "Pick one from the list, or leave it empty.");
  }

  brand(value: string): Promise<string> {
    return this.byCodeOrName("brands", "item_brands", "Brand", value, "Pick one from the list, or leave it empty.");
  }

  vatRate(name: string): Promise<string> {
    return this.find(
      "vat_product",
      `SELECT id, name AS key FROM vat_product_posting_groups WHERE company_id = $1 AND is_active = TRUE`,
      [this.companyId],
      name,
      `VAT Rate "${name}" isn't set up. Pick one from the list, or leave it empty.`,
    );
  }

  /** The posting group a new item gets, as on the item form: the company's first one. */
  async defaultPostingGroup(): Promise<string | null> {
    if (this.postingGroup === undefined) {
      const { rows } = await this.client.query<{ id: string }>(
        `SELECT id FROM inventory_posting_groups WHERE company_id = $1 ORDER BY id ASC LIMIT 1`,
        [this.companyId],
      );
      this.postingGroup = rows[0]?.id ?? null;
    }
    return this.postingGroup;
  }

  /** The item with this code (deleted items don't count), or null. */
  async itemByCode(code: string): Promise<ItemRef | null> {
    const { rows } = await this.client.query<ItemRow>(
      `SELECT id, item_code, base_uom_id, standard_sales_price FROM items
        WHERE company_id = $1 AND deleted_at IS NULL AND UPPER(TRIM(item_code)) = $2
        LIMIT 1`,
      [this.companyId, key(code)],
    );
    return rows[0] ? toRef(rows[0]) : null;
  }

  /** The item with this name, or null. Names saved before they had to differ may match more than one. */
  async itemByName(name: string): Promise<ItemRef | null> {
    const k = key(name);
    if (!this.byName.has(k)) {
      const { rows } = await this.client.query<ItemRow & { total: number }>(
        `SELECT id, item_code, base_uom_id, standard_sales_price, COUNT(*) OVER ()::int AS total FROM items
          WHERE company_id = $1 AND deleted_at IS NULL AND UPPER(TRIM(name)) = $2
          ORDER BY item_code LIMIT 5`,
        [this.companyId, k],
      );
      if (rows.length > 1) {
        const codes = rows.map((r) => r.item_code ?? "no code").join(", ") + (rows[0].total > rows.length ? ", …" : "");
        throw new RowError(
          `${rows[0].total} items are already called "${name}" (${codes}). Put the Item Code of the one you mean on the General tab, ` +
            `or give them different names on screen first.`,
        );
      }
      this.byName.set(k, rows[0] ? toRef(rows[0]) : null);
    }
    return this.byName.get(k) ?? null;
  }

  /** Another item (not exceptId) already called this, or null. */
  async nameTaken(name: string, exceptId: string | null): Promise<{ code: string | null } | null> {
    const { rows } = await this.client.query<{ item_code: string | null }>(
      `SELECT item_code FROM items
        WHERE company_id = $1 AND deleted_at IS NULL AND UPPER(TRIM(name)) = $2 AND ($3::uuid IS NULL OR id <> $3::uuid)
        LIMIT 1`,
      [this.companyId, key(name), exceptId],
    );
    return rows[0] ? { code: rows[0].item_code } : null;
  }

  remember(name: string, item: ItemRef) {
    this.byName.set(key(name), item);
  }

  forget(name: string) {
    this.byName.delete(key(name));
  }

  markFailed(name: string) {
    this.forget(name);
    this.failed.add(key(name));
  }

  hasFailed(name: string): boolean {
    return this.failed.has(key(name));
  }
}

/** What the run knows about the General tab so far. */
interface GeneralTab {
  /** Item Name → General row it is on. */
  names: Map<string, number>;
  /** Item Code → General row it is on. */
  codes: Map<string, number>;
}

/* --------------------------------------------------------------------- helpers */

/** The item a Purchase or Sales row is for, by its Item Name. */
async function findItem(lookups: Lookups, values: Values): Promise<ItemRef & { name: string }> {
  const name = required(values, "Item Name");
  const item = await lookups.itemByName(name);
  if (item) return { ...item, name };
  if (lookups.hasFailed(name)) throw new RowError(`Its item ("${name}") couldn't be saved on the General tab. Fix that row first.`);
  throw new RowError(`There is no item called "${name}". Add it on the General tab, with the same name.`);
}

/** The next free item number from the product series, as the item form's Auto box does. */
async function nextItemCode(client: PoolClient, companyId: string): Promise<string> {
  // Skips a number already taken, e.g. one somebody typed in by hand.
  for (let tries = 0; tries < 1000; tries++) {
    const { rows } = await client.query<{ code: string | null }>(`SELECT get_next_sequence($1, $2) AS code`, [companyId, "product"]);
    const code = rows[0]?.code;
    if (!code) throw new RowError("Item numbering isn't set up. Add a product number series in Setup › Number Series, or fill in Item Code.");
    const taken = await client.query(
      `SELECT 1 FROM items WHERE company_id = $1 AND deleted_at IS NULL AND UPPER(TRIM(item_code)) = $2 LIMIT 1`,
      [companyId, key(code)],
    );
    if (!taken.rowCount) return code;
  }
  throw new RowError("Couldn't find a free item number. Check the product number series in Setup, or fill in Item Code.");
}

/** Says which General row already has this value. */
function claim(seen: Map<string, number>, value: string, row: ImportRow, what: string) {
  const earlier = seen.get(key(value));
  if (earlier !== undefined && earlier !== row.rowNumber) {
    throw new RowError(`${what} ${value} is already on General row ${earlier}. Each item needs its own.`);
  }
  seen.set(key(value), row.rowNumber);
}

/* --------------------------------------------------------------------- General */

async function saveGeneral(client: PoolClient, lookups: Lookups, general: GeneralTab, user: ImportUser, row: ImportRow) {
  const values = row.values;
  const name = required(values, "Item Name");
  const code = text(values["Item Code"]);
  claim(general.names, name, row, "Item Name");
  if (code) claim(general.codes, code, row, "Item Code");

  const typeLabel = oneOf(text(values["Item Type"]), ITEM_TYPES, "Item Type");
  const itemType = typeLabel === null ? null : typeLabel === "Service" ? 2 : 1;

  const baseUnitValue = required(values, "Base UOM");
  const baseUom = await lookups.unit(baseUnitValue, "Base UOM");
  const categoryValue = text(values["Category"]);
  const brandValue = text(values["Brand"]);
  const vatValue = text(values["VAT Rate"]);
  const category = categoryValue ? await lookups.category(categoryValue) : null;
  const brand = brandValue ? await lookups.brand(brandValue) : null;
  const vat = vatValue ? await lookups.vatRate(vatValue) : null;

  // $4.. in the same order for insert and update
  const fields = [
    category,
    brand,
    itemType,
    vat,
    amount(values, "Reorder Point"),
    amount(values, "Net Weight"),
    amount(values, "Gross Weight"),
    amount(values, "Height"),
    amount(values, "Width"),
    amount(values, "Length"),
  ];

  // With a code, the code says which item it is; without one, the name does.
  const existing = code ? await lookups.itemByCode(code) : await lookups.itemByName(name);
  if (code) {
    const other = await lookups.nameTaken(name, existing?.id ?? null);
    if (other) {
      throw new RowError(
        existing
          ? `Another item is already called "${name}"${other.code ? ` (code ${other.code})` : ""}. Item names must be different.`
          : `Item "${name}" already exists with code ${other.code ?? "(none)"}. Use that code, leave Item Code empty, or give this item a different name.`,
      );
    }
  }

  if (!existing) {
    const itemCode = code ?? (await nextItemCode(client, user.companyId));
    const { rows } = await client.query<ItemRow>(
      `INSERT INTO items (
         company_id, item_code, name,
         category_id, brand_id, item_type, vat_product_group_id,
         reorder_qty, net_weight, gross_weight, height, width, length,
         base_uom_id, status, stock_tracking, costing_method, inventory_posting_group_id,
         created_by, updated_by, created_at, updated_at
       ) VALUES (
         $1, $2, $3,
         $4, $5, COALESCE($6::int, 1), $7,
         COALESCE($8::numeric, 0), COALESCE($9::numeric, 0), COALESCE($10::numeric, 0),
         COALESCE($11::numeric, 0), COALESCE($12::numeric, 0), COALESCE($13::numeric, 0),
         $14, 1, TRUE,
         COALESCE((SELECT costing_method FROM companies WHERE id = $1), 'FIFO'), $15,
         $16, $16, NOW(), NOW()
       ) RETURNING id, item_code, base_uom_id, standard_sales_price`,
      [user.companyId, itemCode, name, ...fields, baseUom, await lookups.defaultPostingGroup(), user.userId],
    );
    lookups.remember(name, toRef(rows[0]));
    return;
  }

  if (existing.baseUomId !== baseUom) {
    throw new RowError(
      `${existing.code ?? name} already has a different Base UOM. It can't be changed by import, because stock and prices are counted in it.`,
    );
  }
  const { rows } = await client.query<ItemRow>(
    `UPDATE items SET
       name = $3,
       category_id = COALESCE($4, category_id), brand_id = COALESCE($5, brand_id),
       item_type = COALESCE($6, item_type), vat_product_group_id = COALESCE($7, vat_product_group_id),
       reorder_qty = COALESCE($8, reorder_qty),
       net_weight = COALESCE($9, net_weight), gross_weight = COALESCE($10, gross_weight),
       height = COALESCE($11, height), width = COALESCE($12, width), length = COALESCE($13, length),
       updated_by = $14, updated_at = NOW()
     WHERE id = $1 AND company_id = $2
     RETURNING id, item_code, base_uom_id, standard_sales_price`,
    [existing.id, user.companyId, name, ...fields, user.userId],
  );
  lookups.remember(name, toRef(rows[0]));
}

/* --------------------------------------------------------------------- Purchase */

async function savePurchase(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values) {
  const item = await findItem(lookups, values);
  const unitValue = text(values["Purchase UOM"]);
  const unit = unitValue ? await lookups.unit(unitValue, "Purchase UOM") : null;

  await client.query(
    `UPDATE items SET
       purchase_uom_id = COALESCE($2, purchase_uom_id),
       standard_purchase_price = COALESCE($3, standard_purchase_price),
       updated_by = $4, updated_at = NOW()
     WHERE id = $1`,
    [item.id, unit, amount(values, "Purchase Price"), user.userId],
  );
}

/* --------------------------------------------------------------------- Sales */

async function saveSales(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values) {
  const item = await findItem(lookups, values);
  const unitValue = text(values["Sales UOM"]);
  const unit = unitValue ? await lookups.unit(unitValue, "Sales UOM") : null;
  const standard = amount(values, "Standard Price");
  const minimum = amount(values, "Min. Sales Price");
  const compareWith = standard ?? item.standardSalesPrice;
  if (minimum !== null && compareWith !== null && compareWith > 0 && minimum > compareWith) {
    throw new RowError(`Min. Sales Price (${minimum}) can't be above the Standard Price (${compareWith}).`);
  }

  await client.query(
    `UPDATE items SET
       sales_uom_id = COALESCE($2, sales_uom_id),
       standard_sales_price = COALESCE($3, standard_sales_price),
       minimum_sales_price = COALESCE($4, minimum_sales_price),
       updated_by = $5, updated_at = NOW()
     WHERE id = $1`,
    [item.id, unit, standard, minimum, user.userId],
  );
  if (standard !== null) lookups.remember(item.name, { ...item, standardSalesPrice: standard });
}

/* --------------------------------------------------------------------- run */

/** Saves the whole file, every tab: every row, or none (see shared.ts). */
export function importItemRows(
  target: ItemImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  // General first, then the tabs that point at it; rows keep their order within a tab.
  const ordered = [...rows].sort((a, b) => TABS.indexOf(tabOf(a) ?? "Sales") - TABS.indexOf(tabOf(b) ?? "Sales"));

  return runAllOrNothing(target, ordered, events, (client) => {
    const lookups = new Lookups(client, user.companyId);
    const general: GeneralTab = { names: new Map(), codes: new Map() };
    return {
      save: async (row) => {
        switch (tabOf(row)) {
          case "General":
            return saveGeneral(client, lookups, general, user, row);
          case "Purchase":
            return savePurchase(client, lookups, user, row.values);
          default:
            return saveSales(client, lookups, user, row.values);
        }
      },
      // A failed row may have left a cached item that its rollback undid; later rows explain why.
      rowFailed: (row) => {
        const name = text(row.values["Item Name"]);
        if (!name) return;
        if (tabOf(row) === "General") lookups.markFailed(name);
        else lookups.forget(name);
      },
    };
  });
}
