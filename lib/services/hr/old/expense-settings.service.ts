// lib/services/hr/expense-settings.service.ts
// A company's expense categories, their limits, and the rule about receipts.

import type { PoolClient } from "pg";

import { runQuery } from "@/lib/db";
import type { ExpenseCategoryInput, ExpenseSettingsInput } from "@/lib/validations/hr/expense.schema";
import type { ExpenseCategory, ExpenseSettings } from "@/types/hr/expense";

import { ExpenseError } from "./expense-error";

const DEFAULT_SETTINGS: ExpenseSettings = { receipt_over: 25, policy_notes: null };

const SELECT_CATEGORIES = `
  SELECT id, name, color, kind, mileage_rate::float8 AS mileage_rate,
         limit_amount::float8 AS limit_amount, limit_period, status
  FROM hr_expense_categories
  WHERE company_id = $1
  ORDER BY status, sort_order, name
`;

const SELECT_SETTINGS = `
  SELECT receipt_over::float8 AS receipt_over, policy_notes
  FROM hr_expense_settings WHERE company_id = $1
`;

/** What a company starts with. HR can change all of it. */
const ADD_STARTER_CATEGORIES = `
  INSERT INTO hr_expense_categories (company_id, name, color, kind, mileage_rate, limit_amount, limit_period, sort_order)
  SELECT $1, c.name, c.color, c.kind, c.rate, c.limit_amount, c.period, c.sort_order
  FROM (VALUES
    ('Travel', 'emerald', 'standard', NULL::numeric, NULL::numeric, 'day', 1),
    ('Accommodation', 'sky', 'standard', NULL, 150, 'night', 2),
    ('Meals & entertainment', 'violet', 'standard', NULL, 50, 'day', 3),
    ('Mileage', 'orange', 'mileage', 0.45, NULL, 'day', 4),
    ('Office supplies', 'amber', 'standard', NULL, 100, 'month', 5),
    ('Other', 'slate', 'standard', NULL, NULL, 'day', 6)
  ) AS c(name, color, kind, rate, limit_amount, period, sort_order)
  ON CONFLICT DO NOTHING
`;

function rethrowDuplicate(err: unknown): never {
  if (err instanceof Error && "code" in err && err.code === "23505") {
    throw new ExpenseError("There is already a category with that name.", 409);
  }
  throw err;
}

export class ExpenseSettingsService {
  static async categories(companyId: string): Promise<ExpenseCategory[]> {
    const found = await runQuery<ExpenseCategory>(SELECT_CATEGORIES, [companyId]);
    if (found.rows.length) return found.rows;

    await runQuery(ADD_STARTER_CATEGORIES, [companyId]);
    return (await runQuery<ExpenseCategory>(SELECT_CATEGORIES, [companyId])).rows;
  }

  static async get(companyId: string, client?: PoolClient): Promise<ExpenseSettings> {
    const result = client
      ? await client.query<ExpenseSettings>(SELECT_SETTINGS, [companyId])
      : await runQuery<ExpenseSettings>(SELECT_SETTINGS, [companyId]);
    return result.rows[0] ?? DEFAULT_SETTINGS;
  }

  static async currency(companyId: string): Promise<string> {
    const result = await runQuery<{ base_currency: string | null }>(`SELECT base_currency FROM companies WHERE id = $1`, [
      companyId,
    ]);
    return result.rows[0]?.base_currency || "GBP";
  }

  static async save(companyId: string, userId: string, input: ExpenseSettingsInput): Promise<ExpenseSettings> {
    await runQuery(
      `
      INSERT INTO hr_expense_settings (company_id, receipt_over, policy_notes, updated_by)
      VALUES ($1, $2, NULLIF($3, ''), $4)
      ON CONFLICT (company_id) DO UPDATE
      SET receipt_over = EXCLUDED.receipt_over, policy_notes = EXCLUDED.policy_notes,
          updated_by = EXCLUDED.updated_by, updated_at = now()
      `,
      [companyId, input.receipt_over, input.policy_notes, userId],
    );
    return this.get(companyId);
  }

  static async addCategory(companyId: string, input: ExpenseCategoryInput): Promise<ExpenseCategory[]> {
    try {
      await runQuery(
        `
        INSERT INTO hr_expense_categories (company_id, name, color, kind, mileage_rate, limit_amount, limit_period, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [companyId, ...this.values(input)],
      );
    } catch (err) {
      rethrowDuplicate(err);
    }
    return this.categories(companyId);
  }

  static async updateCategory(companyId: string, id: string, input: ExpenseCategoryInput): Promise<ExpenseCategory[]> {
    try {
      const result = await runQuery<{ id: string }>(
        `
        UPDATE hr_expense_categories
        SET name = $3, color = $4, kind = $5, mileage_rate = $6, limit_amount = $7, limit_period = $8, status = $9,
            updated_at = now()
        WHERE id = $2 AND company_id = $1
        RETURNING id
        `,
        [companyId, id, ...this.values(input)],
      );
      if (!result.rows.length) throw new ExpenseError("That category was not found.", 404);
    } catch (err) {
      rethrowDuplicate(err);
    }
    return this.categories(companyId);
  }

  /** Mileage has a rate and no limit; everything else the other way round. */
  private static values(input: ExpenseCategoryInput): unknown[] {
    const mileage = input.kind === "mileage";
    return [
      input.name,
      input.color,
      input.kind,
      mileage ? input.mileage_rate : null,
      mileage ? null : input.limit_amount,
      input.limit_period,
      input.status,
    ];
  }
}
