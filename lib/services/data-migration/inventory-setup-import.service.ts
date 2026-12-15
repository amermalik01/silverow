// lib/services/data-migration/inventory-setup-import.service.ts
// Data Migration → Inventory Setup: units of measure (uoms), item categories and item brands.
//
// All-or-nothing (see shared.ts). Importing the same file again is safe: a row is matched on its
// code, or — for an entry saved without a code — on its name, and that entry is updated (and gets
// the code). A code matched in different capitals keeps the saved spelling. Empty cells never wipe
// a value that is already saved.

import type { PoolClient } from "pg";

import { text } from "@/lib/import/values";
import {
  oneOf,
  required,
  RowError,
  runAllOrNothing,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const INVENTORY_SETUP_IMPORT_TARGETS = ["uoms", "categories", "brands"] as const;
export type InventorySetupImportTarget = (typeof INVENTORY_SETUP_IMPORT_TARGETS)[number];

const STATUSES = ["Active", "Inactive"] as const;

/** One setup list. Only these fixed table names are ever put into SQL. */
interface SetupList {
  table: "uoms" | "item_categories" | "item_brands";
  noun: string;
  codeLabel: string;
  nameLabel: string;
}

const LISTS: Record<InventorySetupImportTarget, SetupList> = {
  uoms: { table: "uoms", noun: "unit", codeLabel: "UoM Code", nameLabel: "UoM Name" },
  categories: { table: "item_categories", noun: "category", codeLabel: "Category Code", nameLabel: "Category Name" },
  brands: { table: "item_brands", noun: "brand", codeLabel: "Brand Code", nameLabel: "Brand Name" },
};

function status(values: Values): number | null {
  const label = oneOf(text(values["Status"]), STATUSES, "Status");
  return label === null ? null : label === "Active" ? 1 : 0;
}

/**
 * Finds the entry this row is about: same code, or an entry with no code yet and the same name.
 * Refuses a new code whose name already belongs to an entry with a different code, so the list
 * doesn't end up with the same thing twice.
 */
async function findEntry(client: PoolClient, list: SetupList, companyId: string, code: string, name: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string; code: string | null; same_code: boolean }>(
    `SELECT id, code, UPPER(TRIM(COALESCE(code, ''))) = UPPER($2) AS same_code
       FROM ${list.table}
      WHERE company_id = $1
        AND (UPPER(TRIM(COALESCE(code, ''))) = UPPER($2) OR LOWER(TRIM(name)) = LOWER($3))
      ORDER BY same_code DESC, created_at
      LIMIT 2`,
    [companyId, code, name],
  );
  const byCode = rows.find((r) => r.same_code);
  if (byCode) return byCode.id;
  const byName = rows[0];
  if (!byName) return null;
  if (byName.code?.trim()) {
    throw new RowError(
      `Another ${list.noun} is already called "${name}" (code ${byName.code.trim()}). Use that code, or a different name.`,
    );
  }
  return byName.id;
}

/* --------------------------------------------------------------------- Units of measure */

async function saveUnit(client: PoolClient, user: ImportUser, values: Values) {
  const list = LISTS.uoms;
  const code = required(values, list.codeLabel).trim();
  const name = required(values, list.nameLabel).trim();
  const placesText = text(values["Decimal Places"]);
  const places = placesText === null ? null : Number(placesText);
  if (places !== null && (!Number.isInteger(places) || places < 0 || places > 6)) {
    throw new RowError("Decimal Places must be a whole number from 0 to 6");
  }
  const id = await findEntry(client, list, user.companyId, code, name);
  if (id) {
    await client.query(
      `UPDATE uoms SET code = CASE WHEN UPPER(TRIM(COALESCE(code, ''))) = UPPER($2) THEN code ELSE $2 END, name = $3, decimal_places = COALESCE($4, decimal_places), status = COALESCE($5, status)
        WHERE id = $1`,
      [id, code, name, places, status(values)],
    );
  } else {
    await client.query(
      `INSERT INTO uoms (company_id, code, name, decimal_places, status) VALUES ($1, $2, $3, COALESCE($4, 2), COALESCE($5, 1))`,
      [user.companyId, code, name, places, status(values)],
    );
  }
}

/* --------------------------------------------------------------------- Categories */

async function saveCategory(client: PoolClient, user: ImportUser, values: Values) {
  const list = LISTS.categories;
  const code = required(values, list.codeLabel).trim();
  const name = required(values, list.nameLabel).trim();
  const id = await findEntry(client, list, user.companyId, code, name);

  // The parent can be any category already saved, including one from an earlier row of this file.
  const parentValue = text(values["Parent Category"]);
  let parentId: string | null = null;
  if (parentValue) {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM item_categories
        WHERE company_id = $1 AND (UPPER(TRIM(COALESCE(code, ''))) = UPPER($2) OR LOWER(TRIM(name)) = LOWER($2))
        ORDER BY (UPPER(TRIM(COALESCE(code, ''))) = UPPER($2)) DESC LIMIT 1`,
      [user.companyId, parentValue.trim()],
    );
    if (!rows.length) {
      throw new RowError(`Parent Category "${parentValue}" isn't set up. Put the parent on an earlier row, or leave it empty.`);
    }
    parentId = rows[0].id;
    if (id && parentId === id) throw new RowError(`${code} can't be its own Parent Category.`);
    if (id && (await isUnder(client, parentId, id))) {
      throw new RowError(`${code} can't sit under "${parentValue}", because "${parentValue}" is already inside ${code}.`);
    }
  }

  const fields = [text(values["Code Prefix"]), text(values["Description"]), status(values), parentId, user.userId];
  if (id) {
    await client.query(
      `UPDATE item_categories SET code = CASE WHEN UPPER(TRIM(COALESCE(code, ''))) = UPPER($2) THEN code ELSE $2 END, name = $3, code_prefix = COALESCE($4, code_prefix),
         description = COALESCE($5, description), status = COALESCE($6, status), parent_id = COALESCE($7, parent_id),
         updated_by = $8, updated_at = NOW()
       WHERE id = $1`,
      [id, code, name, ...fields],
    );
  } else {
    await client.query(
      `INSERT INTO item_categories (company_id, code, name, code_prefix, description, status, parent_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 1), $7, $8, $8)`,
      [user.companyId, code, name, ...fields],
    );
  }
}

/** True when `categoryId` is `ancestorId` or sits somewhere below it. */
async function isUnder(client: PoolClient, categoryId: string, ancestorId: string): Promise<boolean> {
  const { rows } = await client.query<{ found: boolean }>(
    `WITH RECURSIVE up AS (
       SELECT id, parent_id, 1 AS depth FROM item_categories WHERE id = $1
       UNION ALL
       SELECT c.id, c.parent_id, up.depth + 1 FROM item_categories c JOIN up ON c.id = up.parent_id WHERE up.depth < 50
     )
     SELECT EXISTS (SELECT 1 FROM up WHERE id = $2) AS found`,
    [categoryId, ancestorId],
  );
  return rows[0]?.found ?? false;
}

/* --------------------------------------------------------------------- Brands */

async function saveBrand(client: PoolClient, user: ImportUser, values: Values) {
  const list = LISTS.brands;
  const code = required(values, list.codeLabel).trim();
  const name = required(values, list.nameLabel).trim();
  const id = await findEntry(client, list, user.companyId, code, name);
  if (id) {
    await client.query(
      `UPDATE item_brands SET code = CASE WHEN UPPER(TRIM(COALESCE(code, ''))) = UPPER($2) THEN code ELSE $2 END, name = $3, code_prefix = COALESCE($4, code_prefix), status = COALESCE($5, status)
        WHERE id = $1`,
      [id, code, name, text(values["Code Prefix"]), status(values)],
    );
  } else {
    await client.query(
      `INSERT INTO item_brands (company_id, code, name, code_prefix, status) VALUES ($1, $2, $3, $4, COALESCE($5, 1))`,
      [user.companyId, code, name, text(values["Code Prefix"]), status(values)],
    );
  }
}

/* --------------------------------------------------------------------- run */

/** Saves the whole file: every row, or none (see shared.ts). */
export function importInventorySetupRows(
  target: InventorySetupImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return runAllOrNothing(target, rows, events, (client) => ({
    save: ({ values }) => {
      switch (target) {
        case "uoms":
          return saveUnit(client, user, values);
        case "categories":
          return saveCategory(client, user, values);
        case "brands":
          return saveBrand(client, user, values);
      }
    },
  }));
}
