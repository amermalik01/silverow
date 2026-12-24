// app/api/setup/posting/inventory-system/route.ts
//
// Setup › Inventory: the company's inventory system and costing method.
//
// GET  → inventory_system, costing_method, pending_costing_method,
//        pending_costing_effective_date, has_stock_movements, next_financial_year_start
// PUT  { inventory_system }        set the system (locked once stock has moved)
//      { costing_method }          change the method: at once before any stock movement,
//                                  otherwise scheduled for the next financial year
//      { apply_pending_costing }   apply a scheduled change (from its effective date)

import { NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import {
  applyPendingCostingMethod,
  COSTING_METHODS,
  getInventorySettings,
  INVENTORY_SYSTEMS,
  InventorySettingsError,
  nextFinancialYearStart,
  requestCostingMethodChange,
  type InventorySystem,
} from "@/lib/services/inventory/inventory-settings.service";
import type { CostingMethod } from "@/lib/services/inventory/costing/inventory-costing.service";

async function settingsResponse(companyId: string, extra: Record<string, unknown> = {}) {
  const settings = await getInventorySettings(pool, companyId);
  let nextYear: string | null = null;
  try {
    nextYear = await nextFinancialYearStart(pool, companyId);
  } catch {
    nextYear = null;
  }
  return NextResponse.json({ success: true, ...settings, next_financial_year_start: nextYear, ...extra });
}

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof InventorySettingsError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }
  console.error(fallback, error);
  return NextResponse.json(
    { success: false, error: error instanceof Error ? error.message : fallback },
    { status: 500 },
  );
}

export async function GET() {
  try {
    const companyId = await getCompanyId();
    if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    return await settingsResponse(companyId);
  } catch (error) {
    return errorResponse(error, "Failed to load inventory setup");
  }
}

export async function PUT(req: Request) {
  const companyId = await getCompanyId();
  if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const userId = req.headers.get("x-user-id") || null;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    let message = "Inventory setup saved.";
    const extra: Record<string, unknown> = {};

    if (body.apply_pending_costing) {
      const result = await applyPendingCostingMethod(client, companyId, { userId });
      extra.applied = result;
      message =
        `Costing method changed to ${result.method} from ${result.effective_date}. ` +
        `${result.items_revalued} item(s) in stock revalued` +
        (result.revaluation_total ? ` (difference ${result.revaluation_total}).` : ".");
    }

    if (Object.prototype.hasOwnProperty.call(body, "inventory_system")) {
      const next = String(body.inventory_system ?? "").toUpperCase() as InventorySystem;
      if (!INVENTORY_SYSTEMS.includes(next)) {
        throw new InventorySettingsError("Invalid inventory system.");
      }
      const current = await getInventorySettings(client, companyId);
      if (current.inventory_system !== next) {
        // How every stock movement is posted to the GL: locked once stock has moved, so
        // the inventory and COGS accounts are never half in one system and half in the other
        if (current.has_stock_movements) {
          throw new InventorySettingsError(
            `The inventory system can't be changed from ${current.inventory_system} to ${next}: ` +
              "the company already has stock movements posted under it.",
            409,
          );
        }
        await client.query(
          `UPDATE companies SET inventory_system = $2, updated_at = NOW() WHERE id = $1`,
          [companyId, next],
        );
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, "costing_method")) {
      const method = String(body.costing_method ?? "").toUpperCase() as CostingMethod;
      if (!COSTING_METHODS.includes(method)) throw new InventorySettingsError("Invalid costing method.");
      const after = await requestCostingMethodChange(client, companyId, method);
      if (after.pending_costing_method) {
        message =
          `Stock has already moved this financial year, so the change to ${after.pending_costing_method} ` +
          `is scheduled from ${after.pending_costing_effective_date}. Until then items keep ${after.costing_method}.`;
      } else if (after.costing_method === method) {
        message = `All items now use ${method}.`;
      }
    }

    await client.query("COMMIT");
    return await settingsResponse(companyId, { message, ...extra });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    return errorResponse(error, "Failed to save inventory setup");
  } finally {
    client.release();
  }
}
