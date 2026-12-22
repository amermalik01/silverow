// lib/services/inventory/item-access.ts
//
// Role permissions for the Items module (Setup › Roles › Items, permission module "product"):
//
//   product.view    item list, dashboard, item record, stock, activity, prices, UOMs
//   product.create  add items
//   product.edit    change items, their status, prices and units of measure
//   product.delete  delete items
//   product.export  export the item list
//
// Company admins always pass. Registered once per server start (also in
// scripts/sql/2026-12-22_item_permissions.sql); existing permissions are never changed.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { pool } from "@/lib/db";

export const ITEM_MODULE = "product";
export const ITEM_ACTIONS = ["view", "create", "edit", "delete", "export"] as const;
export type ItemAction = (typeof ITEM_ACTIONS)[number];

export const ITEM_PERMISSIONS = {
  view: "product.view",
  create: "product.create",
  edit: "product.edit",
  delete: "product.delete",
  export: "product.export",
} as const satisfies Record<ItemAction, `product.${ItemAction}`>;

const LABELS: Record<ItemAction, string> = {
  view: "View items",
  create: "Add items",
  edit: "Edit items, prices and units of measure",
  delete: "Delete items",
  export: "Export the item list",
};

const DENIED: Record<ItemAction, string> = {
  view: "You don't have permission to view items.",
  create: "You don't have permission to add items.",
  edit: "You don't have permission to change items.",
  delete: "You don't have permission to delete items.",
  export: "You don't have permission to export items.",
};

let ready: Promise<void> | null = null;

export function ensureItemPermissions(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(
        `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
         SELECT $1::varchar, 'Items', 'IT', 1, 4, true, (SELECT name FROM ref_modules WHERE name = 'inventory' LIMIT 1)
         WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
        [ITEM_MODULE],
      );
      for (const action of ITEM_ACTIONS) {
        const code = ITEM_PERMISSIONS[action];
        const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
        if (exists.rowCount) continue;
        try {
          await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ($1, $2, $3, $4)`, [
            ITEM_MODULE,
            action,
            code,
            LABELS[action],
          ]);
        } catch {
          // auth_permissions.id has no default on some databases
          await pool.query(
            `INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
            [ITEM_MODULE, action, code, LABELS[action]],
          );
        }
      }
    })().catch((error: unknown) => {
      ready = null;
      console.warn("[items] could not register the role permissions:", error);
    });
  }
  return ready;
}

/** 401 / 403 response when the user lacks the item permission, otherwise null. */
export async function itemGuard(action: ItemAction): Promise<NextResponse | null> {
  await ensureItemPermissions();
  const result = await authorize(ITEM_PERMISSIONS[action]);
  if (result.ok) return null;
  return result.response.status === 403 ? NextResponse.json({ error: DENIED[action] }, { status: 403 }) : result.response;
}

/**
 * Wraps a route handler with an item permission check:
 *   export const GET = withItemPermission("view", handleGET);
 * The handler keeps its own signature (and its own company checks).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withItemPermission<H extends (...args: any[]) => Promise<Response>>(action: ItemAction, handler: H): H {
  const wrapped = async (...args: Parameters<H>) => {
    const denied = await itemGuard(action);
    if (denied) return denied;
    return handler(...args);
  };
  return wrapped as unknown as H;
}
