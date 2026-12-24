// lib/services/inventory/inventory-settings.service.ts
//
// Company inventory settings (Setup › Inventory):
//
//   Inventory system   PERPETUAL  every stock movement posts to the GL (inventory, GRNI, COGS)
//                      PERIODIC   stock movements change quantities and cost layers only;
//                                 purchases are expensed at invoice and the inventory account
//                                 is brought to the closing stock value at period end
//                                 (InventoryClosingService)
//   Costing method     one method for every item of the company (FIFO, LIFO, weighted
//                      average, standard). Before any stock has moved it can be changed
//                      freely. Afterwards a change is scheduled for the start of the next
//                      financial year (accounting period) and applied there: stock is
//                      revalued to the new method, then postings continue under it.

import type { PoolClient } from "pg";

import {
  InventoryCostingService,
  roundMoney,
  roundUnitCost,
  type CostingMethod,
} from "./costing/inventory-costing.service";

export type InventorySystem = "PERPETUAL" | "PERIODIC";

type Queryable = Pick<PoolClient, "query">;

export const COSTING_METHODS: CostingMethod[] = ["FIFO", "LIFO", "WEIGHTED_AVERAGE", "STANDARD"];
export const INVENTORY_SYSTEMS: InventorySystem[] = ["PERPETUAL", "PERIODIC"];

export class InventorySettingsError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

export type InventorySettings = {
  inventory_system: InventorySystem;
  costing_method: CostingMethod;
  pending_costing_method: CostingMethod | null;
  pending_costing_effective_date: string | null;
  has_stock_movements: boolean;
};

export function normalizeInventorySystem(value: unknown): InventorySystem {
  return String(value ?? "").trim().toUpperCase() === "PERPETUAL" ? "PERPETUAL" : "PERIODIC";
}

const today = () => new Date().toISOString().slice(0, 10);

export async function getInventorySettings(db: Queryable, companyId: string): Promise<InventorySettings> {
  const { rows } = await db.query(
    `SELECT c.inventory_system::text AS inventory_system,
            c.costing_method::text AS costing_method,
            c.pending_costing_method::text AS pending_costing_method,
            TO_CHAR(c.pending_costing_effective_date, 'YYYY-MM-DD') AS pending_costing_effective_date,
            EXISTS (SELECT 1 FROM inventory_ledger_entries ile WHERE ile.company_id = c.id) AS has_stock_movements
       FROM companies c
      WHERE c.id = $1`,
    [companyId],
  );
  const r = rows[0];
  if (!r) throw new InventorySettingsError("Company not found.", 404);
  const method = COSTING_METHODS.includes(r.costing_method) ? (r.costing_method as CostingMethod) : "FIFO";
  return {
    inventory_system: normalizeInventorySystem(r.inventory_system),
    costing_method: method,
    pending_costing_method: COSTING_METHODS.includes(r.pending_costing_method) ? r.pending_costing_method : null,
    pending_costing_effective_date: r.pending_costing_effective_date ?? null,
    has_stock_movements: Boolean(r.has_stock_movements),
  };
}

export async function getInventorySystem(db: Queryable, companyId: string): Promise<InventorySystem> {
  const { rows } = await db.query(`SELECT inventory_system::text AS s FROM companies WHERE id = $1`, [companyId]);
  return normalizeInventorySystem(rows[0]?.s);
}

/** First day of the next financial year (accounting period) after `fromDate`. */
export async function nextFinancialYearStart(db: Queryable, companyId: string, fromDate = today()): Promise<string> {
  const { rows } = await db.query<{ start: string | null; end: string | null }>(
    `SELECT
       (SELECT TO_CHAR(MIN(start_date), 'YYYY-MM-DD') FROM accounting_periods
         WHERE company_id = $1 AND start_date > $2::date) AS start,
       (SELECT TO_CHAR(end_date + 1, 'YYYY-MM-DD') FROM accounting_periods
         WHERE company_id = $1 AND $2::date BETWEEN start_date AND end_date
         ORDER BY start_date DESC LIMIT 1) AS "end"`,
    [companyId, fromDate],
  );
  const r = rows[0];
  // The period after the current one; else the day after the current period ends
  const candidates = [r?.end, r?.start].filter(Boolean) as string[];
  if (!candidates.length) {
    throw new InventorySettingsError(
      "No financial year covers today. Set up the accounting periods (Setup › Accounting Periods) first.",
    );
  }
  return candidates.sort()[0];
}

/**
 * Refuses a stock posting on or after the date a scheduled costing method change takes
 * effect until the change has been applied (Setup › Inventory › Apply), so no movement of
 * the new year is valued by the old method.
 */
export async function assertCostingMethodCurrent(db: Queryable, companyId: string, postingDate: string): Promise<void> {
  const { rows } = await db.query<{ method: string | null; effective: string | null }>(
    `SELECT pending_costing_method::text AS method,
            TO_CHAR(pending_costing_effective_date, 'YYYY-MM-DD') AS effective
       FROM companies WHERE id = $1`,
    [companyId],
  );
  const r = rows[0];
  if (!r?.method || !r.effective) return;
  if (String(postingDate).slice(0, 10) >= r.effective) {
    throw new Error(
      `The costing method changes to ${r.method} from ${r.effective}. ` +
        "Apply the change in Setup › Inventory before posting stock movements on or after that date.",
    );
  }
}

/**
 * Changes the company costing method. No stock movements yet: applied at once. Otherwise
 * scheduled for the start of the next financial year. Choosing the current method again
 * cancels a scheduled change.
 */
export async function requestCostingMethodChange(
  client: PoolClient,
  companyId: string,
  method: CostingMethod,
): Promise<InventorySettings> {
  if (!COSTING_METHODS.includes(method)) throw new InventorySettingsError("Invalid costing method.");

  await client.query(`SELECT id FROM companies WHERE id = $1 FOR UPDATE`, [companyId]);
  const current = await getInventorySettings(client, companyId);

  if (method === current.costing_method) {
    await client.query(
      `UPDATE companies SET pending_costing_method = NULL, pending_costing_effective_date = NULL, updated_at = NOW()
        WHERE id = $1`,
      [companyId],
    );
    return getInventorySettings(client, companyId);
  }

  if (!current.has_stock_movements) {
    if (method === "STANDARD") await assertStandardCostsReady(client, companyId, false);
    await setCompanyMethod(client, companyId, method);
    return getInventorySettings(client, companyId);
  }

  if (method === "STANDARD") await assertStandardCostsReady(client, companyId, true);
  const effective = await nextFinancialYearStart(client, companyId);
  await client.query(
    `UPDATE companies
        SET pending_costing_method = $2, pending_costing_effective_date = $3::date, updated_at = NOW()
      WHERE id = $1`,
    [companyId, method, effective],
  );
  return getInventorySettings(client, companyId);
}

async function setCompanyMethod(client: PoolClient, companyId: string, method: CostingMethod): Promise<void> {
  await client.query(
    `UPDATE companies
        SET costing_method = $2, pending_costing_method = NULL, pending_costing_effective_date = NULL,
            costing_method_changed_at = NOW(), updated_at = NOW()
      WHERE id = $1`,
    [companyId, method],
  );
  // Every item follows the company (a trigger keeps it so for new and edited items too)
  await client.query(`UPDATE items SET costing_method = $2 WHERE company_id = $1`, [companyId, method]);
}

/** Standard costing needs an approved standard cost on every item (with stock, if `stockedOnly`). */
async function assertStandardCostsReady(client: Queryable, companyId: string, stockedOnly: boolean): Promise<void> {
  const { rows } = await client.query<{ item_code: string }>(
    `SELECT COALESCE(i.item_code, i.name, i.id::text) AS item_code
       FROM items i
      WHERE i.company_id = $1
        AND i.deleted_at IS NULL
        AND (i.fixed_standard_cost IS NULL OR i.fixed_standard_cost < 0)
        AND ($2::boolean = false OR EXISTS (
              SELECT 1 FROM inventory_cost_balances b
               WHERE b.company_id = i.company_id AND b.item_id = i.id AND b.quantity_on_hand > 0))
      ORDER BY 1
      LIMIT 20`,
    [companyId, stockedOnly],
  );
  if (rows.length) {
    throw new InventorySettingsError(
      `Standard costing needs a standard cost on every ${stockedOnly ? "item in stock" : "item"}. Missing: ` +
        rows.map((r) => r.item_code).join(", ") +
        (rows.length === 20 ? " …" : "") +
        ".",
    );
  }
}

export type CostingSwitchResult = {
  method: CostingMethod;
  effective_date: string;
  items_revalued: number;
  revaluation_total: number;
  journal_id: string | null;
};

/**
 * Applies a scheduled costing method change (from its effective date on). Per item in stock:
 *   → FIFO / LIFO / weighted average: the stock keeps its value; the layer values are
 *     brought in line with the item's cost balance (no GL entry).
 *   → standard: stock is revalued to quantity × standard cost; the difference is posted to
 *     the purchase price variance account (perpetual) or left to the period-end closing
 *     stock valuation (periodic).
 * Runs in the caller's transaction.
 */
export async function applyPendingCostingMethod(
  client: PoolClient,
  companyId: string,
  opts: { userId?: string | null; asOfDate?: string } = {},
): Promise<CostingSwitchResult> {
  await client.query(`SELECT id FROM companies WHERE id = $1 FOR UPDATE`, [companyId]);
  const settings = await getInventorySettings(client, companyId);
  const method = settings.pending_costing_method;
  const effective = settings.pending_costing_effective_date;
  if (!method || !effective) throw new InventorySettingsError("There is no scheduled costing method change.");
  const asOf = opts.asOfDate ?? today();
  if (asOf < effective) {
    throw new InventorySettingsError(`The change to ${method} can be applied from ${effective}.`);
  }
  if (method === "STANDARD") await assertStandardCostsReady(client, companyId, true);

  const { rows: items } = await client.query<{ item_id: string; fixed_standard_cost: string | null }>(
    `SELECT b.item_id::text AS item_id, i.fixed_standard_cost::text AS fixed_standard_cost
       FROM inventory_cost_balances b
       JOIN items i ON i.id = b.item_id AND i.company_id = b.company_id
      WHERE b.company_id = $1 AND b.quantity_on_hand > 0
      ORDER BY b.item_id`,
    [companyId],
  );

  const perpetual = settings.inventory_system === "PERPETUAL";
  const glLines: { account_id: string; debit: number; credit: number; item_id: string; description: string }[] = [];
  let revaluationTotal = 0;

  for (const it of items) {
    const balance = await InventoryCostingService.lockBalance(client, companyId, it.item_id);
    if (balance.quantityOnHand <= 0) continue;

    let targetValue = roundMoney(balance.inventoryValue);
    if (method === "STANDARD") {
      const std = roundUnitCost(Number(it.fixed_standard_cost));
      targetValue = roundMoney(balance.quantityOnHand * std);
      const diff = roundMoney(targetValue - balance.inventoryValue);
      if (Math.abs(diff) >= 0.01) {
        await InventoryCostingService.applyMovement(client, balance, {
          companyId,
          itemId: it.item_id,
          postingDate: effective,
          transactionType: "COSTING_METHOD_CHANGE",
          direction: "REVALUE",
          quantity: 0,
          totalCost: diff,
          costingMethod: method,
          referenceType: "COSTING_METHOD_CHANGE",
          referenceId: companyId,
        });
        revaluationTotal = roundMoney(revaluationTotal + diff);
        if (perpetual) {
          const { AccountResolutionService } = await import("@/lib/services/gl/account-resolution.service");
          const accounts = await AccountResolutionService.resolvePurchaseAccounts(client, companyId, it.item_id);
          const offset = accounts.purchase_price_variance_account_id || accounts.cogs_account_id;
          if (!offset) {
            throw new InventorySettingsError(
              "A purchase price variance (or COGS) account is needed to post the standard cost revaluation.",
            );
          }
          const abs = Math.abs(diff);
          glLines.push(
            { account_id: accounts.inventory_account_id, debit: diff > 0 ? abs : 0, credit: diff < 0 ? abs : 0, item_id: it.item_id, description: "Revaluation to standard cost" },
            { account_id: offset, debit: diff < 0 ? abs : 0, credit: diff > 0 ? abs : 0, item_id: it.item_id, description: "Revaluation to standard cost" },
          );
        }
      }
    }

    // Layers carry the item's value from now on, spread by quantity (FIFO / LIFO take
    // them as they are; standard and average take the balance)
    await client.query(
      `WITH layers AS (
         SELECT id, remaining_quantity,
                SUM(remaining_quantity) OVER () AS total_qty,
                ROW_NUMBER() OVER (ORDER BY posting_date DESC, created_at DESC, id DESC) AS rn
           FROM inventory_ledger_entries
          WHERE company_id = $1 AND item_id = $2 AND direction = 'IN' AND remaining_quantity > 0
       ), shares AS (
         SELECT id, rn, ROUND($3::numeric * remaining_quantity / NULLIF(total_qty, 0), 2) AS value FROM layers
       ), fixed AS (
         SELECT id, CASE WHEN rn = 1 THEN value + ($3::numeric - SUM(value) OVER ()) ELSE value END AS value FROM shares
       )
       UPDATE inventory_ledger_entries ile
          SET remaining_value = GREATEST(fixed.value, 0)
         FROM fixed
        WHERE ile.id = fixed.id`,
      [companyId, it.item_id, targetValue],
    );
  }

  let journalId: string | null = null;
  if (glLines.length) {
    const { GLPostingService } = await import("@/lib/services/gl/gl-posting.service");
    const posted = await GLPostingService.postJournal(client, {
      company_id: companyId,
      entry_date: effective,
      source: "INVENTORY",
      journal_type: "INVENTORY_REVALUATION",
      reference: `COSTING-${method}`,
      source_id: null,
      description: `Stock revalued for the change to ${method} costing`,
      created_by: opts.userId ?? null,
      lines: glLines,
    });
    journalId = posted.id;
  }

  await setCompanyMethod(client, companyId, method);

  return {
    method,
    effective_date: effective,
    items_revalued: items.length,
    revaluation_total: revaluationTotal,
    journal_id: journalId,
  };
}

