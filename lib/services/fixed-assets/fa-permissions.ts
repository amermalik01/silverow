// lib/services/fixed-assets/fa-permissions.ts
//
// Role permissions for the Fixed Assets module (Setup › Roles › Fixed Assets):
//
//   fixed_asset.view    open the module: dashboard, register, assets, schedules, history, transfers, disposals
//   fixed_asset.create  add assets (incl. import), save depreciation drafts, transfer assets, save disposal drafts
//   fixed_asset.edit    change assets and disposal drafts
//   fixed_asset.delete  delete assets, depreciation drafts and disposal drafts; cancel transfers
//   fixed_asset.post    post depreciation runs and disposals to the G/L
//
// Company admins always have every permission. Setup › Fixed Assets (categories with G/L accounts)
// stays admin only; users who may add assets can quick-add locations, departments and sub-categories.
//
// The permissions are registered once per server start (also in
// scripts/sql/2026-12-22_fixed_asset_permissions.sql).

import { pool } from "@/lib/db";

export const FA_MODULE = "fixed_asset";

export const FA_ACTIONS = ["view", "create", "edit", "delete", "post"] as const;
export type FaAction = (typeof FA_ACTIONS)[number];

export const FA_PERMISSIONS = {
  view: "fixed_asset.view",
  create: "fixed_asset.create",
  edit: "fixed_asset.edit",
  delete: "fixed_asset.delete",
  post: "fixed_asset.post",
} as const satisfies Record<FaAction, `fixed_asset.${FaAction}`>;

const LABELS: Record<FaAction, string> = {
  view: "View fixed assets",
  create: "Add fixed assets, transfers, disposals and depreciation runs",
  edit: "Edit fixed assets and disposal drafts",
  delete: "Delete fixed assets and drafts, cancel transfers",
  post: "Post depreciation and disposals to the G/L",
};

let ready: Promise<void> | null = null;

export function ensureFaPermissions(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      // The module row is shared with the Fixed Asset number series (Setup › Module Codes)
      await pool.query(
        `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
         SELECT $1::varchar, 'Fixed Assets', 'FA-', 1, 4, true
         WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
        [FA_MODULE],
      );
      await pool.query(`UPDATE ref_modules SET display_name = 'Fixed Assets' WHERE name = $1 AND display_name = 'Fixed Asset'`, [FA_MODULE]);

      for (const action of FA_ACTIONS) {
        const code = FA_PERMISSIONS[action];
        const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
        if (exists.rowCount) continue;
        try {
          await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ($1, $2, $3, $4)`, [
            FA_MODULE,
            action,
            code,
            LABELS[action],
          ]);
        } catch {
          // auth_permissions.id has no default on some databases
          await pool.query(
            `INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
            [FA_MODULE, action, code, LABELS[action]],
          );
        }
      }
    })().catch((error: unknown) => {
      ready = null;
      console.warn("[fixed assets] could not register the role permissions:", error);
    });
  }
  return ready;
}
