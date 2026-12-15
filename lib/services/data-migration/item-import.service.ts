// lib/services/data-migration/item-import.service.ts
// Data Migration → Items: saves rows from the Item, Units of Measure, Sales Price and Warehouse
// templates into the records the item screens use (items, item_uoms, price_lists +
// price_list_items, item_warehouses).
//
// All-or-nothing (see shared.ts). Importing the same file again is safe:
//   Item       – matched on Item Code, updates that item
//   Units      – matched on Item Code + Unit, updates that unit
//   Sales      – price list matched on Customer + Price List Name + dates; item price on item + unit
//   Warehouse  – matched on Item Code + Warehouse + Location, updates that row
// Empty cells never wipe a value that is already saved.

import type { PoolClient } from "pg";

import { text } from "@/lib/import/values";
import {
  amount,
  date,
  oneOf,
  optionalYesNo,
  required,
  RowError,
  runAllOrNothing,
  SetupLookups,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const ITEM_IMPORT_TARGETS = ["items", "item_uoms", "item_sales_prices", "item_warehouses"] as const;
export type ItemImportTarget = (typeof ITEM_IMPORT_TARGETS)[number];

const STATUSES = ["Active", "Inactive"] as const;
const COSTING_METHODS = { FIFO: "FIFO", LIFO: "LIFO", "Weighted Average": "WEIGHTED_AVERAGE", Standard: "STANDARD" } as const;
type CostingLabel = keyof typeof COSTING_METHODS;
const FIXED_PRICE = "Fixed Price";

interface Item {
  id: string;
  baseUomId: string;
  purchaseUomId: string | null;
  salesUomId: string | null;
  standardSalesPrice: number | null;
}

interface Customer {
  id: string;
  currencyId: string | null;
}

/** Lookups loaded once per import. */
class Lookups extends SetupLookups {
  private items = new Map<string, Item | null>();
  private baseCurrency?: string | null;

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

  unit(value: string, label = "Unit"): Promise<string> {
    return this.byCodeOrName("uoms", "uoms", label, value, "Use a unit code like PC, or add it in Setup › Inventory › Units of Measure.");
  }

  category(value: string): Promise<string> {
    return this.byCodeOrName("categories", "item_categories", "Category", value, "Use its code or name, or leave it empty.");
  }

  brand(value: string): Promise<string> {
    return this.byCodeOrName("brands", "item_brands", "Brand", value, "Use its code or name, or leave it empty.");
  }

  warehouse(value: string): Promise<string> {
    return this.byCodeOrName("warehouses", "warehouses", "Warehouse", value, "Use its code, e.g. WRH0001.");
  }

  vatProductGroup(name: string): Promise<string> {
    return this.find(
      "vat_product",
      `SELECT id, name AS key FROM vat_product_posting_groups WHERE company_id = $1 AND is_active = TRUE`,
      [this.companyId],
      name,
      `VAT Product Group "${name}" isn't set up. Check the name, or leave it empty.`,
    );
  }

  inventoryPostingGroup(name: string): Promise<string> {
    return this.find(
      "inventory_posting",
      `SELECT id, name AS key FROM inventory_posting_groups WHERE company_id = $1`,
      [this.companyId],
      name,
      `Inventory Posting Group "${name}" isn't set up. Check the name, or leave it empty.`,
    );
  }

  /** "Fixed Price", or one of the sales offer methods in setup. */
  async offerMethod(value: string): Promise<string> {
    if (value.trim().toLowerCase() === FIXED_PRICE.toLowerCase()) return FIXED_PRICE;
    await this.find(
      "offer_method",
      `SELECT id, name AS key FROM price_offer_method WHERE company_id = $1 AND module_type = 'sales' AND is_active`,
      [this.companyId],
      value,
      `Offer Method "${value}" isn't set up. Use Fixed Price or one of your sales offer methods, or leave it empty.`,
    );
    return value.trim();
  }

  /** A storage location inside a warehouse, by its code or title. */
  async location(warehouseId: string, value: string, warehouseLabel: string): Promise<string> {
    const { rows } = await this.client.query<{ id: string }>(
      `SELECT id FROM warehouse_locations
        WHERE warehouse_id = $1 AND (LOWER(TRIM(code)) = LOWER($2) OR LOWER(TRIM(title)) = LOWER($2))
        LIMIT 1`,
      [warehouseId, value.trim()],
    );
    if (!rows.length) throw new RowError(`Warehouse ${warehouseLabel} has no location called "${value}". Leave it empty, or use one of its locations.`);
    return rows[0].id;
  }

  async ownCurrency(): Promise<string | null> {
    if (this.baseCurrency === undefined) {
      const { rows } = await this.client.query<{ currency_id: string | null }>(
        `SELECT COALESCE(
           (SELECT cc.currency_id FROM company_currencies cc
             WHERE cc.company_id = co.id AND cc.is_base AND cc.status = 1 LIMIT 1),
           co.currency_id,
           (SELECT c.id FROM currencies c WHERE UPPER(c.code) = UPPER(co.base_currency) LIMIT 1)
         ) AS currency_id
         FROM companies co WHERE co.id = $1`,
        [this.companyId],
      );
      this.baseCurrency = rows[0]?.currency_id ?? null;
    }
    return this.baseCurrency;
  }

  async customer(code: string): Promise<Customer> {
    const { rows } = await this.client.query<{ id: string; currency_id: string | null }>(
      `SELECT id, currency_id FROM parties
        WHERE company_id = $1 AND is_customer AND UPPER(customer_code) = UPPER($2) LIMIT 1`,
      [this.companyId, code.trim()],
    );
    if (!rows.length) throw new RowError(`There is no customer with code ${code}. Check the code, or import the customer first.`);
    return { id: rows[0].id, currencyId: rows[0].currency_id };
  }

  /** The item with this code (deleted items don't count), or null. */
  async item(code: string): Promise<Item | null> {
    const key = code.trim().toUpperCase();
    if (!this.items.has(key)) {
      const { rows } = await this.client.query<{
        id: string;
        base_uom_id: string;
        purchase_uom_id: string | null;
        sales_uom_id: string | null;
        standard_sales_price: string | null;
      }>(
        `SELECT id, base_uom_id, purchase_uom_id, sales_uom_id, standard_sales_price FROM items
          WHERE company_id = $1 AND deleted_at IS NULL AND UPPER(item_code) = $2
          ORDER BY created_at LIMIT 1`,
        [this.companyId, key],
      );
      const r = rows[0];
      this.items.set(
        key,
        r
          ? {
              id: r.id,
              baseUomId: r.base_uom_id,
              purchaseUomId: r.purchase_uom_id,
              salesUomId: r.sales_uom_id,
              standardSalesPrice: r.standard_sales_price === null ? null : Number(r.standard_sales_price),
            }
          : null,
      );
    }
    return this.items.get(key) ?? null;
  }

  /** Forget what is cached for an item, so the next row reads it fresh. */
  forget(code: string) {
    this.items.delete(code.trim().toUpperCase());
  }
}

async function findItem(lookups: Lookups, values: Values): Promise<Item & { code: string }> {
  const code = required(values, "Item Code");
  const item = await lookups.item(code);
  if (!item) throw new RowError(`There is no item with code ${code}. Import it in Item first.`);
  return { ...item, code };
}

/* --------------------------------------------------------------------- Item */

async function saveItem(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values) {
  const code = required(values, "Item Code");
  const name = required(values, "Item Name");
  const statusLabel = oneOf(text(values["Status"]), STATUSES, "Status");
  const status = statusLabel === null ? null : statusLabel === "Active" ? 1 : 0;
  const costingLabel = oneOf(text(values["Costing Method"]), Object.keys(COSTING_METHODS) as CostingLabel[], "Costing Method");
  const costing = costingLabel ? COSTING_METHODS[costingLabel] : null;

  const baseUnitValue = required(values, "Base Unit");
  const baseUom = await lookups.unit(baseUnitValue, "Base Unit");
  const categoryValue = text(values["Category"]);
  const brandValue = text(values["Brand"]);
  const vatValue = text(values["VAT Product Group"]);
  const postingValue = text(values["Inventory Posting Group"]);
  const category = categoryValue ? await lookups.category(categoryValue) : null;
  const brand = brandValue ? await lookups.brand(brandValue) : null;
  const vat = vatValue ? await lookups.vatProductGroup(vatValue) : null;
  const posting = postingValue ? await lookups.inventoryPostingGroup(postingValue) : null;

  const minimumQty = amount(values, "Minimum Qty");
  const maximumQty = amount(values, "Maximum Qty");
  if (minimumQty !== null && maximumQty !== null && maximumQty < minimumQty) {
    throw new RowError("Maximum Qty can't be below Minimum Qty");
  }
  const minimumPrice = amount(values, "Minimum Sales Price");
  const salesPrice = amount(values, "Standard Sales Price");
  if (minimumPrice !== null && salesPrice !== null && minimumPrice > salesPrice) {
    throw new RowError("Minimum Sales Price can't be above Standard Sales Price");
  }

  // $5.. in the same order for insert and update
  const fields = [
    text(values["Description"]),
    text(values["Barcode"]),
    status,
    category,
    brand,
    vat,
    posting,
    costing,
    salesPrice,
    minimumPrice,
    amount(values, "Standard Purchase Price"),
    amount(values, "Reorder Qty"),
    minimumQty,
    maximumQty,
    text(values["HS Code"]),
    amount(values, "Weight"),
    amount(values, "Net Weight"),
    amount(values, "Gross Weight"),
    amount(values, "Length"),
    amount(values, "Width"),
    amount(values, "Height"),
    amount(values, "Volume"),
    optionalYesNo(values, "Track Stock"),
    optionalYesNo(values, "Allow Negative Stock"),
    optionalYesNo(values, "Serial Numbers"),
    optionalYesNo(values, "Batch Numbers"),
    optionalYesNo(values, "Expiry Dates"),
  ];

  const existing = await lookups.item(code);
  if (existing && existing.baseUomId !== baseUom) {
    throw new RowError(
      `${code} already exists with a different Base Unit. The base unit can't be changed by import, because stock and prices are counted in it.`,
    );
  }

  if (!existing) {
    await client.query(
      `INSERT INTO items (
         company_id, item_code, name, base_uom_id, purchase_uom_id, sales_uom_id,
         description, barcode, status, category_id, brand_id, vat_product_group_id, inventory_posting_group_id,
         costing_method, standard_sales_price, minimum_sales_price, standard_purchase_price,
         reorder_qty, minimum_qty, maximum_qty, hs_code,
         weight, net_weight, gross_weight, length, width, height, volume,
         stock_tracking, allow_negative_stock, is_serialized, is_batch_tracked, has_expiry,
         created_by, updated_by
       ) VALUES (
         $1, $2, $3, $4, $4, $4,
         $5, $6, COALESCE($7, 1), $8, $9, $10, $11,
         COALESCE($12, 'FIFO'), $13, $14, $15,
         $16, $17, $18, $19,
         $20, $21, $22, $23, $24, $25, $26,
         COALESCE($27, TRUE), COALESCE($28, FALSE), COALESCE($29, FALSE), COALESCE($30, FALSE), COALESCE($31, FALSE),
         $32, $32
       )`,
      [user.companyId, code, name, baseUom, ...fields, user.userId],
    );
  } else {
    await client.query(
      `UPDATE items SET
         name = $3, base_uom_id = $4,
         description = COALESCE($5, description), barcode = COALESCE($6, barcode), status = COALESCE($7, status),
         category_id = COALESCE($8, category_id), brand_id = COALESCE($9, brand_id),
         vat_product_group_id = COALESCE($10, vat_product_group_id),
         inventory_posting_group_id = COALESCE($11, inventory_posting_group_id),
         costing_method = COALESCE($12, costing_method),
         standard_sales_price = COALESCE($13, standard_sales_price),
         minimum_sales_price = COALESCE($14, minimum_sales_price),
         standard_purchase_price = COALESCE($15, standard_purchase_price),
         reorder_qty = COALESCE($16, reorder_qty), minimum_qty = COALESCE($17, minimum_qty),
         maximum_qty = COALESCE($18, maximum_qty), hs_code = COALESCE($19, hs_code),
         weight = COALESCE($20, weight), net_weight = COALESCE($21, net_weight), gross_weight = COALESCE($22, gross_weight),
         length = COALESCE($23, length), width = COALESCE($24, width), height = COALESCE($25, height),
         volume = COALESCE($26, volume),
         stock_tracking = COALESCE($27, stock_tracking), allow_negative_stock = COALESCE($28, allow_negative_stock),
         is_serialized = COALESCE($29, is_serialized), is_batch_tracked = COALESCE($30, is_batch_tracked),
         has_expiry = COALESCE($31, has_expiry),
         updated_by = $32, updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [existing.id, user.companyId, name, baseUom, ...fields, user.userId],
    );
  }
  lookups.forget(code);
}

/* --------------------------------------------------------------------- Units of measure */

async function saveUnit(client: PoolClient, lookups: Lookups, values: Values) {
  const item = await findItem(lookups, values);
  const unitValue = required(values, "Unit");
  const uom = await lookups.unit(unitValue);
  if (uom === item.baseUomId) {
    throw new RowError(`${unitValue} is already ${item.code}'s base unit. List only its other units here, e.g. a box or a pallet.`);
  }
  const factor = amount(values, "Quantity in Base Unit");
  if (factor === null) throw new RowError("Quantity in Base Unit is empty");
  if (factor <= 0) throw new RowError("Quantity in Base Unit must be more than 0");

  await client.query(
    `INSERT INTO item_uoms (item_id, uom_id, is_base, conversion_factor, barcode, length, width, height, weight, volume)
     VALUES ($1, $2, FALSE, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (item_id, uom_id) DO UPDATE SET
       conversion_factor = EXCLUDED.conversion_factor,
       barcode = COALESCE(EXCLUDED.barcode, item_uoms.barcode),
       length = COALESCE(EXCLUDED.length, item_uoms.length),
       width = COALESCE(EXCLUDED.width, item_uoms.width),
       height = COALESCE(EXCLUDED.height, item_uoms.height),
       weight = COALESCE(EXCLUDED.weight, item_uoms.weight),
       volume = COALESCE(EXCLUDED.volume, item_uoms.volume)`,
    [
      item.id, uom, factor, text(values["Barcode"]),
      amount(values, "Length"), amount(values, "Width"), amount(values, "Height"), amount(values, "Weight"), amount(values, "Volume"),
    ],
  );

  // Yes makes this the unit the item is bought/sold in; No moves it back to the base unit if it was this one.
  const purchase = optionalYesNo(values, "Purchase Unit");
  const sales = optionalYesNo(values, "Sales Unit");
  const pick = (flag: boolean | null, current: string | null) =>
    flag === true ? uom : flag === false && current === uom ? item.baseUomId : current;
  const purchaseUom = pick(purchase, item.purchaseUomId);
  const salesUom = pick(sales, item.salesUomId);
  if (purchaseUom !== item.purchaseUomId || salesUom !== item.salesUomId) {
    await client.query(`UPDATE items SET purchase_uom_id = $2, sales_uom_id = $3, updated_at = NOW() WHERE id = $1`, [
      item.id,
      purchaseUom,
      salesUom,
    ]);
    lookups.forget(item.code);
  }
}

/* --------------------------------------------------------------------- Sales prices */

async function saveSalesPrice(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values) {
  const listName = required(values, "Price List Name");
  const customer = await lookups.customer(required(values, "Customer Code"));
  required(values, "Start Date");
  required(values, "End Date");
  const start = date(values, "Start Date");
  const end = date(values, "End Date");
  if (start && end && end < start) throw new RowError("End Date can't be before Start Date");

  const currencyCode = text(values["Currency"]);
  const currency = currencyCode ? await lookups.currency(currencyCode) : null;
  const offerValue = text(values["Offer Method"]);
  const offer = offerValue ? await lookups.offerMethod(offerValue) : null;

  const item = await findItem(lookups, values);
  const unitValue = text(values["Unit"]);
  const uom = unitValue ? await lookups.unit(unitValue) : (item.salesUomId ?? item.baseUomId);
  if (uom !== item.baseUomId) {
    const known = await client.query(`SELECT 1 FROM item_uoms WHERE item_id = $1 AND uom_id = $2`, [item.id, uom]);
    if (!known.rowCount) {
      throw new RowError(`${item.code} isn't sold in ${unitValue ?? "that unit"}. Add the unit in Item Hierarchy of Unit of Measure first.`);
    }
  }

  const offered = amount(values, "Offered Price");
  if (offered === null) throw new RowError("Offered Price is empty");
  const standard = amount(values, "Standard Price") ?? item.standardSalesPrice ?? 0;
  const minQty = amount(values, "Minimum Order Qty") ?? 1;
  const maxQty = amount(values, "Maximum Order Qty");
  if (maxQty !== null && maxQty < minQty) throw new RowError("Maximum Order Qty can't be below Minimum Order Qty");

  // One price list per customer + name + dates; its rows are the items on it.
  const found = await client.query<{ id: string }>(
    `SELECT id FROM price_lists
      WHERE company_id = $1 AND list_type = 'SALES' AND party_id = $2 AND LOWER(TRIM(name)) = LOWER(TRIM($3))
        AND start_date = $4::date AND end_date = $5::date
      ORDER BY created_at LIMIT 1`,
    [user.companyId, customer.id, listName, start, end],
  );
  let listId = found.rows[0]?.id;
  if (listId) {
    await client.query(
      `UPDATE price_lists SET currency_id = COALESCE($2, currency_id), offer_method = COALESCE($3, offer_method),
         updated_by = $4, updated_at = NOW()
       WHERE id = $1`,
      [listId, currency, offer, user.userId],
    );
  } else {
    const listCurrency = currency ?? customer.currencyId ?? (await lookups.ownCurrency());
    if (!listCurrency) throw new RowError("Currency is empty and your company has no currency set. Fill in Currency.");
    const created = await client.query<{ id: string }>(
      `INSERT INTO price_lists (company_id, name, list_type, party_id, offer_method, start_date, end_date, currency_id, status,
                                created_by, updated_by, created_at, updated_at)
       VALUES ($1, $2, 'SALES', $3, $4, $5, $6, $7, 1, $8, $8, NOW(), NOW())
       RETURNING id`,
      [user.companyId, listName.trim(), customer.id, offer ?? FIXED_PRICE, start, end, listCurrency, user.userId],
    );
    listId = created.rows[0].id;
  }

  await client.query(
    `INSERT INTO price_list_items (price_list_id, item_id, uom_id, standard_price, offered_price, min_order_qty, max_order_qty,
                                   has_volume_discount, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, NOW(), NOW())
     ON CONFLICT (price_list_id, item_id, uom_id) DO UPDATE SET
       standard_price = EXCLUDED.standard_price,
       offered_price = EXCLUDED.offered_price,
       min_order_qty = EXCLUDED.min_order_qty,
       max_order_qty = COALESCE(EXCLUDED.max_order_qty, price_list_items.max_order_qty),
       updated_at = NOW()`,
    [listId, item.id, uom, standard, offered, minQty, maxQty],
  );
}

/* --------------------------------------------------------------------- Warehouses */

async function saveWarehouse(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values) {
  const item = await findItem(lookups, values);
  const warehouseValue = required(values, "Warehouse");
  const warehouse = await lookups.warehouse(warehouseValue);
  const locationValue = text(values["Location"]);
  const location = locationValue ? await lookups.location(warehouse, locationValue, warehouseValue) : null;
  const isDefault = optionalYesNo(values, "Default");
  const currencyCode = text(values["Currency"]);
  if (currencyCode) await lookups.currency(currencyCode);

  const fields = [
    text(values["Unit of Measure"]),
    text(values["Cost Frequency"]),
    currencyCode?.toUpperCase() ?? null,
    amount(values, "Cost"),
    date(values, "Start Date"),
    text(values["Comments"]),
  ];

  if (isDefault) {
    await client.query(
      `UPDATE item_warehouses SET is_default = FALSE, updated_at = NOW()
        WHERE item_id = $1 AND is_default
          AND NOT (warehouse_id = $2 AND storage_location_id IS NOT DISTINCT FROM $3::uuid)`,
      [item.id, warehouse, location],
    );
  }

  const updated = await client.query(
    `UPDATE item_warehouses SET
       unit_of_measure = COALESCE($4, unit_of_measure), cost_frequency = COALESCE($5, cost_frequency),
       currency = COALESCE($6, currency), cost = COALESCE($7, cost), start_date = COALESCE($8::date, start_date),
       comments = COALESCE($9, comments), is_default = COALESCE($10, is_default), updated_at = NOW()
     WHERE id = (SELECT id FROM item_warehouses
                  WHERE item_id = $1 AND warehouse_id = $2 AND storage_location_id IS NOT DISTINCT FROM $3::uuid
                  ORDER BY created_at LIMIT 1)`,
    [item.id, warehouse, location, ...fields, isDefault],
  );
  if (updated.rowCount) return;

  // A new row takes the warehouse's own storage terms for anything left empty (currency: yours if it has none).
  await client.query(
    `INSERT INTO item_warehouses (company_id, item_id, warehouse_id, storage_location_id, unit_of_measure, cost_frequency,
                                  currency, cost, start_date, comments, is_default, status)
     SELECT $1, $2, w.id, $4,
            COALESCE($5, w.unit_of_measure), COALESCE($6, w.cost_frequency),
            COALESCE($7, (SELECT c.code FROM currencies c WHERE c.id = COALESCE(w.currency_id, $12::uuid))),
            COALESCE($8, w.cost, 0), COALESCE($9::date, CURRENT_DATE), $10, COALESCE($11, FALSE), 1
       FROM warehouses w WHERE w.id = $3`,
    [user.companyId, item.id, warehouse, location, ...fields, isDefault, await lookups.ownCurrency()],
  );
}

/* --------------------------------------------------------------------- run */

/** Saves the whole file: every row, or none (see shared.ts). */
export function importItemRows(
  target: ItemImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return runAllOrNothing(target, rows, events, (client) => {
    const lookups = new Lookups(client, user.companyId);
    return {
      save: ({ values }) => {
        switch (target) {
          case "items":
            return saveItem(client, lookups, user, values);
          case "item_uoms":
            return saveUnit(client, lookups, values);
          case "item_sales_prices":
            return saveSalesPrice(client, lookups, user, values);
          case "item_warehouses":
            return saveWarehouse(client, lookups, user, values);
        }
      },
      // A failed row may have left a cached item that its rollback undid; read it fresh next time.
      rowFailed: (row) => {
        const code = text(row.values["Item Code"]);
        if (code) lookups.forget(code);
      },
    };
  });
}
