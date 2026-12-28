// app/api/inventory/items/route.ts

import { NextResponse } from "next/server";
import { withItemPermission } from "@/lib/services/inventory/item-access";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { ItemSchema, ItemWarehouseSchema } from "@/lib/validations/item.schema";
import { isItemCodeTaken, itemCodeTakenMessage } from "@/lib/services/inventory/item-code";
import { z } from "zod";

type ItemWarehouseInput = z.infer<typeof ItemWarehouseSchema>;

const toCleanOrNull = (val: unknown) => {
  if (
    !val ||
    typeof val !== "string" ||
    val.trim() === "" ||
    val === "undefined" ||
    val === "null"
  ) {
    return null;
  }
  return val.trim();
};

const toDateOrNull = (val: unknown) => {
  const str = toCleanOrNull(val);
  if (!str) return null;
  const parsedDate = new Date(str);
  return isNaN(parsedDate.getTime()) ? null : str;
};

const toNumberOrDefault = (val: unknown, fallback = 0) => {
  if (val === null || val === undefined || val === "") return fallback;
  const num = Number(val);
  return isNaN(num) ? fallback : num;
};

/* ==========================================================
   1. GET ITEMS LIST (GET /api/inventory/items)
============================================================ */
async function handleGET(req: Request) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json(
      { error: "Access Denied. Unauthorized Session Check." },
      { status: 401 },
    );
  }

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search")?.trim() || "";

  const whereClauses: string[] = ["i.company_id = $1", "i.deleted_at IS NULL"];
  const values: (string | number)[] = [companyId];

  if (search) {
    whereClauses.push(`(
      i.item_code ILIKE $2 OR 
      i.name ILIKE $2 OR 
      i.barcode ILIKE $2
    )`);
    values.push(`%${search}%`);
  }

  const query = `
    SELECT
      i.id,
      i.item_code,
      i.barcode,
      i.name,
      c.name AS category_name,
      b.name AS brand_name,
      i.inventory_posting_group_id,
      ipg.name AS posting_group_name,
      i.item_type,
      CASE i.item_type
        WHEN 1 THEN 'Inventory'
        WHEN 2 THEN 'Service'
        WHEN 3 THEN 'Non Inventory'
        WHEN 4 THEN 'Raw Material'
        WHEN 5 THEN 'Finished Goods'
        WHEN 6 THEN 'Asset'
      END AS item_type_label,
      i.status,
      CASE i.status
        WHEN 1 THEN 'Active'
        WHEN 2 THEN 'Inactive'
        WHEN 3 THEN 'Discontinued'
      END AS status_label
    FROM items i
    LEFT JOIN item_categories c ON c.id = i.category_id
    LEFT JOIN item_brands b ON b.id = i.brand_id
    LEFT JOIN inventory_posting_groups ipg ON ipg.id = i.inventory_posting_group_id
    WHERE ${whereClauses.join(" AND ")}
    ORDER BY i.name ASC
  `;

  const client = await pool.connect();
  try {
    const result = await client.query(query, values);
    return NextResponse.json(result.rows);
  } catch (err) {
    console.error("Fetch Items Error: ", err);
    return NextResponse.json(
      { error: "Internal error fetching inventory items." },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}

/* ==========================================================
   2. CREATE ITEM (POST /api/inventory/items)
============================================================ */
async function handlePOST(req: Request) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json(
      { error: "Unauthorized operation sequence blocked." },
      { status: 401 },
    );
  }

  try {
    const rawBody = await req.json();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Fetch Company Default Posting Group (used if missing in payload/migration)
      const defaultGroupRes = await client.query(
        `SELECT id FROM inventory_posting_groups WHERE company_id = $1 ORDER BY id ASC LIMIT 1`,
        [companyId],
      );
      const companyDefaultPostingGroupId = defaultGroupRes.rows[0]?.id || null;

      // Handle both Single Item Creation and Bulk Migration Payloads
      const isBatchMigration = Array.isArray(rawBody.items);
      const itemsToProcess = isBatchMigration
        ? rawBody.items
        : [rawBody.item || rawBody];

      const insertedItems = [];

      for (const rawItemData of itemsToProcess) {
        const validatedItem = ItemSchema.parse(rawItemData);

        const rawWarehouses = Array.isArray(rawItemData.warehouses)
          ? rawItemData.warehouses
          : Array.isArray(rawBody.warehouses)
            ? rawBody.warehouses
            : [];

        const validatedWarehouses: ItemWarehouseInput[] = rawWarehouses
          .filter(
            (w: unknown) =>
              w &&
              typeof w === "object" &&
              (w as Record<string, unknown>).warehouse_id,
          )
          .map((w: unknown) => ItemWarehouseSchema.parse(w));


        const rawPriceOffers = Array.isArray(rawItemData.priceOffers)
          ? rawItemData.priceOffers
          : Array.isArray(rawBody.priceOffers)
            ? rawBody.priceOffers
            : [];

        let item_code = validatedItem.item_code || null;

        // Auto-generate code if not supplied in single-item creation or migration
        if (!item_code) {
          // const codeResult = await client.query(
          //   `SELECT generate_item_code($1, $2, $3) AS code`,
          //   [
          //     companyId,
          //     validatedItem.category_id || null,
          //     validatedItem.brand_id || null,
          //   ],
          // );
          // item_code = codeResult.rows[0]?.code || null;

          const codeResult = await client.query(
            "SELECT get_next_sequence($1, 'product') AS code",
            [companyId],
          );
          item_code = codeResult.rows[0]?.code || null;
        }

        // Use supplied posting group or fall back to company default
        const postingGroupId =
          toCleanOrNull(validatedItem.inventory_posting_group_id) ||
          companyDefaultPostingGroupId;

        const itemInsertQuery = `
          INSERT INTO items (
            company_id, item_code, barcode, name, description,
            category_id, brand_id, base_uom_id, purchase_uom_id, sales_uom_id,
            item_type, status, stock_tracking, reorder_qty, net_weight, gross_weight, height, 
            width, length, minimum_sales_price, standard_sales_price,
            standard_purchase_price, standard_cost, costing_method, inventory_posting_group_id,
            inventory_gl_id, cogs_gl_id, sales_gl_id, purchase_gl_id,vat_product_group_id,
            tracking_type,
            created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15, $16, $17, $18,
            $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
            COALESCE($31, 'NONE'), NOW(), NOW()
          ) RETURNING *;
        `;

        const itemValues = [
          companyId,
          item_code,
          toCleanOrNull(validatedItem.barcode),
          validatedItem.name.trim(),
          toCleanOrNull(validatedItem.description),
          toCleanOrNull(validatedItem.category_id),
          toCleanOrNull(validatedItem.brand_id),
          validatedItem.base_uom_id,
          toCleanOrNull(validatedItem.purchase_uom_id),
          toCleanOrNull(validatedItem.sales_uom_id),
          toNumberOrDefault(validatedItem.item_type, 1),
          toNumberOrDefault(validatedItem.status, 1),
          !!validatedItem.stock_tracking,
          toNumberOrDefault(validatedItem.reorder_qty, 0),
          
          toNumberOrDefault(validatedItem.net_weight, 0),
          toNumberOrDefault(validatedItem.gross_weight, 0),

          toNumberOrDefault(validatedItem.height, 0),
          toNumberOrDefault(validatedItem.width, 0),
          toNumberOrDefault(validatedItem.length, 0),

          toNumberOrDefault(validatedItem.minimum_sales_price, 0),
          toNumberOrDefault(validatedItem.standard_sales_price, 0),

          toNumberOrDefault(validatedItem.standard_purchase_price, 0),
          toNumberOrDefault(validatedItem.standard_cost, 0),
          // toNumberOrDefault(validatedItem.costing_method, 1),
          validatedItem.costing_method,
          postingGroupId,
          toCleanOrNull(validatedItem.inventory_gl_id),
          toCleanOrNull(validatedItem.cogs_gl_id),
          toCleanOrNull(validatedItem.sales_gl_id),
          toCleanOrNull(validatedItem.purchase_gl_id),
          toCleanOrNull(validatedItem.vat_product_group_id),
          validatedItem.tracking_type ?? null,
        ];

        const itemResult = await client.query(itemInsertQuery, itemValues);
        const newItem = itemResult.rows[0];

        // Process Warehouse assignments
        if (validatedWarehouses.length > 0) {
          const warehouseInsertQuery = `
            INSERT INTO item_warehouses (
              company_id, item_id, warehouse_id, storage_location_id,
              unit_of_measure, cost_frequency, currency, cost,
              is_default, status, start_date, comments
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          `;

          for (const wrh of validatedWarehouses) {
            if (wrh.warehouse_id && wrh.warehouse_id.trim() !== "") {
              await client.query(warehouseInsertQuery, [
                companyId,
                newItem.id,
                wrh.warehouse_id,
                toCleanOrNull(wrh.storage_location_id),
                toCleanOrNull(wrh.unit_of_measure),
                toCleanOrNull(wrh.cost_frequency),
                toCleanOrNull(wrh.currency),
                toNumberOrDefault(wrh.cost, 0),
                !!wrh.is_default,
                toNumberOrDefault(wrh.status, 1),
                toDateOrNull(wrh.start_date),
                toCleanOrNull(wrh.comments),
              ]);
            }
          }
        }

        // Process Price Offers & Volume Discounts
        for (const offer of rawPriceOffers) {
          let priceListId = offer.id;

          if (!priceListId) {
            const plInsertRes = await client.query(
              `
              INSERT INTO price_lists (
                company_id, name, list_type, party_id, offer_method, start_date, end_date, currency_id, status
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
              RETURNING id
              `,
              [
                companyId,
                offer.name || "Item Price Offer",
                offer.list_type || "SALES",
                toCleanOrNull(offer.party_id),
                offer.offer_method || "Phone",//"Fixed Price",
                toDateOrNull(offer.start_date) || new Date(),
                toDateOrNull(offer.end_date) ||
                  new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                toCleanOrNull(offer.currency_id) || null,
              ],
            );
            priceListId = plInsertRes.rows[0].id;
          }

          const pliInsertRes = await client.query(
            `
            INSERT INTO price_list_items (
              price_list_id, item_id, uom_id, standard_price, offered_price, min_order_qty, max_order_qty, has_volume_discount
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING id
            `,
            [
              priceListId,
              newItem.id,
              toCleanOrNull(validatedItem.base_uom_id),
              toNumberOrDefault(
                offer.standard_price,
                toNumberOrDefault(validatedItem.standard_sales_price, 0),
              ),
              toNumberOrDefault(offer.offered_price, 0),
              toNumberOrDefault(offer.min_order_qty, 1),
              toNumberOrDefault(offer.max_order_qty, 100),
              !!offer.has_volume_discount,
            ],
          );

          const priceListItemId = pliInsertRes.rows[0].id;

          if (
            offer.has_volume_discount &&
            Array.isArray(offer.volume_discounts)
          ) {
            for (const vd of offer.volume_discounts) {
              await client.query(
                `
                INSERT INTO price_list_volume_discounts (
                  price_list_item_id, min_order_qty, discount_type, discount_value, discounted_price
                ) VALUES ($1, $2, $3, $4, $5)
                `,
                [
                  priceListItemId,
                  toNumberOrDefault(vd.min_order_qty, 1),
                  vd.discount_type || "PERCENTAGE",
                  toNumberOrDefault(vd.discount_value, 0),
                  toNumberOrDefault(vd.discounted_price, 0),
                ],
              );
            }
          }
        }

        insertedItems.push(newItem);
      }

      await client.query("COMMIT");

      if (isBatchMigration) {
        return NextResponse.json(
          {
            success: true,
            message: `Successfully migrated ${insertedItems.length} items.`,
            count: insertedItems.length,
          },
          { status: 201 },
        );
      }

      return NextResponse.json(
        { success: true, id: insertedItems[0].id, item: insertedItems[0] },
        { status: 201 },
      );
    } catch (txErr) {
      await client.query("ROLLBACK");
      if (isItemCodeTaken(txErr)) {
        const code = typeof rawBody?.item_code === "string" ? rawBody.item_code : rawBody?.item?.item_code;
        return NextResponse.json({ error: itemCodeTakenMessage(typeof code === "string" ? code : null) }, { status: 409 });
      }
      console.error("Transaction failure trace: ", txErr);
      return NextResponse.json(
        {
          error:
            txErr instanceof Error
              ? txErr.message
              : "Database engine failure executing persistence profiles.",
        },
        { status: 400 },
      );
    } finally {
      client.release();
    }
  } catch (parseErr: unknown) {
    return NextResponse.json(
      {
        error:
          parseErr instanceof Error
            ? parseErr.message
            : "Payload validation failure.",
      },
      { status: 400 },
    );
  }
}


/* import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { ItemSchema, ItemWarehouseSchema } from "@/lib/validations/item.schema";
import { z } from "zod";

type ItemWarehouseInput = z.infer<typeof ItemWarehouseSchema>;

const toCleanOrNull = (val: unknown) => {
  if (
    !val ||
    typeof val !== "string" ||
    val.trim() === "" ||
    val === "undefined" ||
    val === "null"
  ) {
    return null;
  }
  return val.trim();
};

const toDateOrNull = (val: unknown) => {
  const str = toCleanOrNull(val);
  if (!str) return null;
  const parsedDate = new Date(str);
  return isNaN(parsedDate.getTime()) ? null : str;
};

const toNumberOrDefault = (val: unknown, fallback = 0) => {
  if (val === null || val === undefined || val === "") return fallback;
  const num = Number(val);
  return isNaN(num) ? fallback : num;
};


export async function GET(req: Request) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json(
      { error: "Access Denied. Unauthorized Session Check." },
      { status: 401 },
    );
  }

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search")?.trim() || "";

  const whereClauses: string[] = ["i.company_id = $1", "i.deleted_at IS NULL"];
  const values: (string | number)[] = [companyId];

  if (search) {
    whereClauses.push(`(
      i.item_code ILIKE $2 OR 
      i.name ILIKE $2 OR 
      i.barcode ILIKE $2
    )`);
    values.push(`%${search}%`);
  }

  const query = `
    SELECT
      i.id,
      i.item_code,
      i.barcode,
      i.name,
      c.name AS category_name,
      b.name AS brand_name,
      i.inventory_posting_group_id,
      ipg.name AS posting_group_name,
      i.item_type,
      CASE i.item_type
        WHEN 1 THEN 'Inventory'
        WHEN 2 THEN 'Service'
        WHEN 3 THEN 'Non Inventory'
        WHEN 4 THEN 'Raw Material'
        WHEN 5 THEN 'Finished Goods'
        WHEN 6 THEN 'Asset'
      END AS item_type_label,
      i.status,
      CASE i.status
        WHEN 1 THEN 'Active'
        WHEN 2 THEN 'Inactive'
        WHEN 3 THEN 'Discontinued'
      END AS status_label
    FROM items i
    LEFT JOIN item_categories c ON c.id = i.category_id
    LEFT JOIN item_brands b ON b.id = i.brand_id
    LEFT JOIN inventory_posting_groups ipg ON ipg.id = i.inventory_posting_group_id
    WHERE ${whereClauses.join(" AND ")}
    ORDER BY i.name ASC
  `;

  const client = await pool.connect();
  try {
    const result = await client.query(query, values);
    return NextResponse.json(result.rows);
  } catch (err) {
    console.error("Fetch Items Error: ", err);
    return NextResponse.json(
      { error: "Internal error fetching inventory items." },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}


export async function POST(req: Request) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json(
      { error: "Unauthorized operation sequence blocked." },
      { status: 401 },
    );
  }

  try {
    const rawBody = await req.json();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Fetch Company Default Posting Group (used if missing in payload/migration)
      const defaultGroupRes = await client.query(
        `SELECT id FROM inventory_posting_groups WHERE company_id = $1 ORDER BY id ASC LIMIT 1`,
        [companyId],
      );
      const companyDefaultPostingGroupId = defaultGroupRes.rows[0]?.id || null;

      // Handle both Single Item Creation and Bulk Migration Payloads
      const isBatchMigration = Array.isArray(rawBody.items);
      const itemsToProcess = isBatchMigration
        ? rawBody.items
        : [rawBody.item || rawBody];

      const insertedItems = [];

      for (const rawItemData of itemsToProcess) {
        const validatedItem = ItemSchema.parse(rawItemData);

        const rawWarehouses = Array.isArray(rawItemData.warehouses)
          ? rawItemData.warehouses
          : Array.isArray(rawBody.warehouses)
            ? rawBody.warehouses
            : [];

        const validatedWarehouses: ItemWarehouseInput[] = rawWarehouses
          .filter(
            (w: unknown) =>
              w &&
              typeof w === "object" &&
              (w as Record<string, unknown>).warehouse_id,
          )
          .map((w: unknown) => ItemWarehouseSchema.parse(w));


        const rawPriceOffers = Array.isArray(rawItemData.priceOffers)
          ? rawItemData.priceOffers
          : Array.isArray(rawBody.priceOffers)
            ? rawBody.priceOffers
            : [];

        let item_code = validatedItem.item_code || null;

        // Auto-generate code if not supplied in single-item creation or migration
        if (!item_code) {
          // const codeResult = await client.query(
          //   `SELECT generate_item_code($1, $2, $3) AS code`,
          //   [
          //     companyId,
          //     validatedItem.category_id || null,
          //     validatedItem.brand_id || null,
          //   ],
          // );
          // item_code = codeResult.rows[0]?.code || null;

          const codeResult = await client.query(
            "SELECT get_next_sequence($1, 'product') AS code",
            [companyId],
          );
          item_code = codeResult.rows[0]?.code || null;
        }

        // Use supplied posting group or fall back to company default
        const postingGroupId =
          toCleanOrNull(validatedItem.inventory_posting_group_id) ||
          companyDefaultPostingGroupId;

        const itemInsertQuery = `
          INSERT INTO items (
            company_id, item_code, barcode, name, description,
            category_id, brand_id, base_uom_id, purchase_uom_id, sales_uom_id,
            item_type, status, stock_tracking, reorder_qty, net_weight, gross_weight, height, 
            width, length, minimum_sales_price, standard_sales_price,
            standard_purchase_price, standard_cost, costing_method, inventory_posting_group_id,
            inventory_gl_id, cogs_gl_id, sales_gl_id, purchase_gl_id,vat_product_group_id,
            created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15, $16, $17, $18,
            $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, NOW(), NOW()
          ) RETURNING *;
        `;

        const itemValues = [
          companyId,
          item_code,
          toCleanOrNull(validatedItem.barcode),
          validatedItem.name.trim(),
          toCleanOrNull(validatedItem.description),
          toCleanOrNull(validatedItem.category_id),
          toCleanOrNull(validatedItem.brand_id),
          validatedItem.base_uom_id,
          toCleanOrNull(validatedItem.purchase_uom_id),
          toCleanOrNull(validatedItem.sales_uom_id),
          toNumberOrDefault(validatedItem.item_type, 1),
          toNumberOrDefault(validatedItem.status, 1),
          !!validatedItem.stock_tracking,
          toNumberOrDefault(validatedItem.reorder_qty, 0),
          
          toNumberOrDefault(validatedItem.net_weight, 0),
          toNumberOrDefault(validatedItem.gross_weight, 0),

          toNumberOrDefault(validatedItem.height, 0),
          toNumberOrDefault(validatedItem.width, 0),
          toNumberOrDefault(validatedItem.length, 0),

          toNumberOrDefault(validatedItem.minimum_sales_price, 0),
          toNumberOrDefault(validatedItem.standard_sales_price, 0),

          toNumberOrDefault(validatedItem.standard_purchase_price, 0),
          toNumberOrDefault(validatedItem.standard_cost, 0),
          // toNumberOrDefault(validatedItem.costing_method, 1),
          validatedItem.costing_method,
          postingGroupId,
          toCleanOrNull(validatedItem.inventory_gl_id),
          toCleanOrNull(validatedItem.cogs_gl_id),
          toCleanOrNull(validatedItem.sales_gl_id),
          toCleanOrNull(validatedItem.purchase_gl_id),
          toCleanOrNull(validatedItem.vat_product_group_id),
        ];

        const itemResult = await client.query(itemInsertQuery, itemValues);
        const newItem = itemResult.rows[0];

        // Process Warehouse assignments
        if (validatedWarehouses.length > 0) {
          const warehouseInsertQuery = `
            INSERT INTO item_warehouses (
              company_id, item_id, warehouse_id, storage_location_id,
              unit_of_measure, cost_frequency, currency, cost,
              is_default, status, start_date, comments
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          `;

          for (const wrh of validatedWarehouses) {
            if (wrh.warehouse_id && wrh.warehouse_id.trim() !== "") {
              await client.query(warehouseInsertQuery, [
                companyId,
                newItem.id,
                wrh.warehouse_id,
                toCleanOrNull(wrh.storage_location_id),
                toCleanOrNull(wrh.unit_of_measure),
                toCleanOrNull(wrh.cost_frequency),
                toCleanOrNull(wrh.currency),
                toNumberOrDefault(wrh.cost, 0),
                !!wrh.is_default,
                toNumberOrDefault(wrh.status, 1),
                toDateOrNull(wrh.start_date),
                toCleanOrNull(wrh.comments),
              ]);
            }
          }
        }

        // Process Price Offers & Volume Discounts
        for (const offer of rawPriceOffers) {
          let priceListId = offer.id;

          if (!priceListId) {
            const plInsertRes = await client.query(
              `
              INSERT INTO price_lists (
                company_id, name, list_type, party_id, offer_method, start_date, end_date, currency_id, status
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
              RETURNING id
              `,
              [
                companyId,
                offer.name || "Item Price Offer",
                offer.list_type || "SALES",
                toCleanOrNull(offer.party_id),
                offer.offer_method || "Phone",//"Fixed Price",
                toDateOrNull(offer.start_date) || new Date(),
                toDateOrNull(offer.end_date) ||
                  new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                toCleanOrNull(offer.currency_id) || null,
              ],
            );
            priceListId = plInsertRes.rows[0].id;
          }

          const pliInsertRes = await client.query(
            `
            INSERT INTO price_list_items (
              price_list_id, item_id, uom_id, standard_price, offered_price, min_order_qty, max_order_qty, has_volume_discount
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING id
            `,
            [
              priceListId,
              newItem.id,
              toCleanOrNull(validatedItem.base_uom_id),
              toNumberOrDefault(
                offer.standard_price,
                toNumberOrDefault(validatedItem.standard_sales_price, 0),
              ),
              toNumberOrDefault(offer.offered_price, 0),
              toNumberOrDefault(offer.min_order_qty, 1),
              toNumberOrDefault(offer.max_order_qty, 100),
              !!offer.has_volume_discount,
            ],
          );

          const priceListItemId = pliInsertRes.rows[0].id;

          if (
            offer.has_volume_discount &&
            Array.isArray(offer.volume_discounts)
          ) {
            for (const vd of offer.volume_discounts) {
              await client.query(
                `
                INSERT INTO price_list_volume_discounts (
                  price_list_item_id, min_order_qty, discount_type, discount_value, discounted_price
                ) VALUES ($1, $2, $3, $4, $5)
                `,
                [
                  priceListItemId,
                  toNumberOrDefault(vd.min_order_qty, 1),
                  vd.discount_type || "PERCENTAGE",
                  toNumberOrDefault(vd.discount_value, 0),
                  toNumberOrDefault(vd.discounted_price, 0),
                ],
              );
            }
          }
        }

        insertedItems.push(newItem);
      }

      await client.query("COMMIT");

      if (isBatchMigration) {
        return NextResponse.json(
          {
            success: true,
            message: `Successfully migrated ${insertedItems.length} items.`,
            count: insertedItems.length,
          },
          { status: 201 },
        );
      }

      return NextResponse.json(
        { success: true, id: insertedItems[0].id, item: insertedItems[0] },
        { status: 201 },
      );
    } catch (txErr) {
      await client.query("ROLLBACK");
      console.error("Transaction failure trace: ", txErr);
      return NextResponse.json(
        {
          error:
            txErr instanceof Error
              ? txErr.message
              : "Database engine failure executing persistence profiles.",
        },
        { status: 400 },
      );
    } finally {
      client.release();
    }
  } catch (parseErr: unknown) {
    return NextResponse.json(
      {
        error:
          parseErr instanceof Error
            ? parseErr.message
            : "Payload validation failure.",
      },
      { status: 400 },
    );
  }
} */

// Role permissions (Setup › Roles › Items), see lib/services/inventory/item-access.ts
export const GET = withItemPermission("view", handleGET);
export const POST = withItemPermission("create", handlePOST);
