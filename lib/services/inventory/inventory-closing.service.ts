// lib/services/inventory/inventory-closing.service.ts
//
// Closing stock valuation (periodic inventory system).
//
// Under the periodic system stock movements post nothing to the GL: purchases are expensed
// at invoice. At the end of each period the inventory account(s) are brought to the value
// of the stock on hand at that date:
//
//   Stock value at date   Σ of the item cost movements up to the date (receipts, opening
//                         balances, returns, journals, shipments, revaluations), valued by
//                         the company's costing method
//   GL balance at date    Σ debit − credit of the inventory account up to the date
//   Adjustment            stock value − GL balance:
//                           increase → DR Inventory / CR Change in inventory (COGS)
//                           decrease → DR Change in inventory (COGS) / CR Inventory
//
// Each run posts only the difference, so a later period (or a re-run) adjusts from where the
// previous one left off.

import type { PoolClient } from "pg";

import { AccountResolutionService } from "@/lib/services/gl/account-resolution.service";
import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";

import { roundMoney } from "./costing/inventory-costing.service";
import { getInventorySystem, InventorySettingsError } from "./inventory-settings.service";

type Queryable = Pick<PoolClient, "query">;

export type ClosingValuationRow = {
  inventory_account_id: string;
  inventory_account_code: string | null;
  inventory_account_name: string | null;
  change_account_id: string;
  change_account_code: string | null;
  change_account_name: string | null;
  items: number;
  stock_value: number;
  gl_balance: number;
  adjustment: number;
};

export type ClosingValuationPreview = {
  as_of_date: string;
  rows: ClosingValuationRow[];
  total_stock_value: number;
  total_gl_balance: number;
  total_adjustment: number;
  last_run: { as_of_date: string; adjustment: number; posted_at: string } | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function accountNames(db: Queryable, companyId: string, ids: string[]) {
  if (!ids.length) return new Map<string, { code: string | null; name: string | null }>();
  const { rows } = await db.query<{ id: string; code: string | null; name: string | null }>(
    `SELECT id::text AS id, code, name FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`,
    [companyId, ids],
  );
  return new Map(rows.map((r) => [r.id, { code: r.code, name: r.name }]));
}

export const InventoryClosingService = {
  async preview(client: PoolClient, companyId: string, asOfDate: string): Promise<ClosingValuationPreview> {
    if (!DATE.test(asOfDate)) throw new InventorySettingsError("Choose a valid closing date.");

    // Stock value of every item at the date
    const { rows: values } = await client.query<{ item_id: string; value: string }>(
      `SELECT m.item_id::text AS item_id,
              SUM(CASE m.direction WHEN 'IN' THEN m.total_cost WHEN 'OUT' THEN -m.total_cost ELSE m.total_cost END) AS value
         FROM inventory_cost_movements m
        WHERE m.company_id = $1 AND m.posting_date <= $2::date
        GROUP BY m.item_id`,
      [companyId, asOfDate],
    );

    // Grouped by the item's inventory account and its change-in-inventory (COGS) account
    const groups = new Map<string, { inv: string; change: string; items: number; value: number }>();
    for (const v of values) {
      const accounts = await AccountResolutionService.resolvePurchaseAccounts(client, companyId, v.item_id);
      const change = accounts.cogs_account_id || accounts.purchase_account_id;
      if (!change) {
        throw new InventorySettingsError(
          `Item ${v.item_id} has no COGS (or purchase) account to post the change in inventory to.`,
        );
      }
      const key = `${accounts.inventory_account_id}|${change}`;
      const g = groups.get(key) ?? { inv: accounts.inventory_account_id, change, items: 0, value: 0 };
      g.items += 1;
      g.value = roundMoney(g.value + Number(v.value || 0));
      groups.set(key, g);
    }

    // GL balance of each inventory account at the date (spread over its groups by value)
    const invIds = [...new Set([...groups.values()].map((g) => g.inv))];
    const { rows: balances } = invIds.length
      ? await client.query<{ account_id: string; balance: string }>(
          `SELECT account_id::text AS account_id, COALESCE(SUM(debit - credit), 0) AS balance
             FROM gl_ledger_entries
            WHERE company_id = $1 AND account_id = ANY($2::uuid[]) AND posting_date <= $3::date
            GROUP BY account_id`,
          [companyId, invIds, asOfDate],
        )
      : { rows: [] as { account_id: string; balance: string }[] };
    const glByAccount = new Map(balances.map((b) => [b.account_id, Number(b.balance || 0)]));

    const names = await accountNames(client, companyId, [
      ...new Set([...groups.values()].flatMap((g) => [g.inv, g.change])),
    ]);

    const rows: ClosingValuationRow[] = [];
    for (const inv of invIds) {
      const parts = [...groups.values()].filter((g) => g.inv === inv);
      const glTotal = roundMoney(glByAccount.get(inv) ?? 0);
      const valueTotal = roundMoney(parts.reduce((s, g) => s + g.value, 0));
      let glLeft = glTotal;
      parts.forEach((g, i) => {
        // The GL balance is per account: the first group of an account carries what the
        // others don't (one change account per inventory account is the usual case)
        const share = i === parts.length - 1 ? glLeft : valueTotal ? roundMoney((glTotal * g.value) / valueTotal) : 0;
        glLeft = roundMoney(glLeft - share);
        rows.push({
          inventory_account_id: g.inv,
          inventory_account_code: names.get(g.inv)?.code ?? null,
          inventory_account_name: names.get(g.inv)?.name ?? null,
          change_account_id: g.change,
          change_account_code: names.get(g.change)?.code ?? null,
          change_account_name: names.get(g.change)?.name ?? null,
          items: g.items,
          stock_value: g.value,
          gl_balance: share,
          adjustment: roundMoney(g.value - share),
        });
      });
    }

    const last = await client.query<{ as_of_date: string; adjustment: string; posted_at: string }>(
      `SELECT TO_CHAR(as_of_date, 'YYYY-MM-DD') AS as_of_date, adjustment, posted_at::text AS posted_at
         FROM inventory_closing_valuations WHERE company_id = $1
        ORDER BY as_of_date DESC, posted_at DESC LIMIT 1`,
      [companyId],
    );

    return {
      as_of_date: asOfDate,
      rows,
      total_stock_value: roundMoney(rows.reduce((s, r) => s + r.stock_value, 0)),
      total_gl_balance: roundMoney(rows.reduce((s, r) => s + r.gl_balance, 0)),
      total_adjustment: roundMoney(rows.reduce((s, r) => s + r.adjustment, 0)),
      last_run: last.rows[0]
        ? { ...last.rows[0], adjustment: Number(last.rows[0].adjustment) }
        : null,
    };
  },

  /** Posts the closing stock adjustment at `asOfDate` (periodic companies only). */
  async post(client: PoolClient, companyId: string, asOfDate: string, userId?: string | null) {
    const system = await getInventorySystem(client, companyId);
    if (system !== "PERIODIC") {
      throw new InventorySettingsError(
        "Closing stock valuation is for the periodic inventory system: perpetual companies post stock to the GL as it moves.",
      );
    }
    const gate = await validateLedgerPostingDate(companyId, asOfDate);
    if (!gate.allowed) throw new InventorySettingsError(gate.reason || "The closing date is not open for posting.");

    // One closing run at a time per company
    await client.query(`SELECT id FROM companies WHERE id = $1 FOR UPDATE`, [companyId]);

    const preview = await this.preview(client, companyId, asOfDate);
    const lines = preview.rows
      .filter((r) => Math.abs(r.adjustment) >= 0.01)
      .flatMap((r) => {
        const amount = Math.abs(r.adjustment);
        const up = r.adjustment > 0;
        const description = `Closing stock valuation ${asOfDate}`;
        return [
          { account_id: r.inventory_account_id, debit: up ? amount : 0, credit: up ? 0 : amount, description },
          { account_id: r.change_account_id, debit: up ? 0 : amount, credit: up ? amount : 0, description },
        ];
      });

    let journalId: string | null = null;
    if (lines.length) {
      const posted = await GLPostingService.postJournal(client, {
        company_id: companyId,
        entry_date: asOfDate,
        source: "INVENTORY",
        journal_type: "INVENTORY_CLOSING",
        reference: `STOCK-CLOSE-${asOfDate}`,
        source_id: null,
        description: `Closing stock valuation at ${asOfDate}`,
        created_by: userId ?? null,
        lines,
      });
      journalId = posted.id;
    }

    await client.query(
      `INSERT INTO inventory_closing_valuations (company_id, as_of_date, stock_value, gl_balance, adjustment, journal_id, posted_by)
       VALUES ($1, $2::date, $3, $4, $5, $6, $7)`,
      [
        companyId,
        asOfDate,
        preview.total_stock_value,
        preview.total_gl_balance,
        preview.total_adjustment,
        journalId,
        userId ?? null,
      ],
    );

    return { ...preview, journal_id: journalId };
  },
};
