// lib/services/fixed-assets/fa-setup.service.ts
//
// Setup › Fixed Assets: locations, departments, categories (depreciation defaults + G/L accounts),
// sub-categories; and the custodian (HR employee) lookup.

import type { PoolClient } from "pg";
import { z } from "zod";

import { EMPLOYEE_NAME } from "@/lib/services/hr/hr-scope";
import { faCategorySchema, faListItemSchema, faSubCategorySchema } from "@/lib/validations/fixed-asset.schema";
import type { FaCategory, FaListItem, FaListType, FaSettings, FaSubCategory } from "@/types/fixed-asset";
import { FixedAssetError, query, withTransaction } from "./fa-common";

const DEFAULT_SETTINGS: FaSettings = { first_depreciation_month: "PURCHASE_MONTH" };

const faSettingsSchema = z.object({
  first_depreciation_month: z.enum(["PURCHASE_MONTH", "NEXT_MONTH"], { message: "Choose when depreciation starts." }),
});

const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "23505";

function parse<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.infer<T> {
  const r = schema.safeParse(raw);
  if (!r.success) throw new FixedAssetError(r.error.issues[0]?.message ?? "Invalid data.", 422);
  return r.data;
}

export const FA_LIST_TYPES: Record<FaListType, string> = { locations: "Location", departments: "Department" };
export const isFaListType = (v: string): v is FaListType => v in FA_LIST_TYPES;

const ACCOUNT_FIELDS = [
  "asset_account_id",
  "accum_depr_account_id",
  "depr_expense_account_id",
  "disposal_gain_account_id",
  "disposal_loss_account_id",
] as const;

/** Every account id given belongs to the company's chart of accounts. */
async function checkAccounts(client: PoolClient, companyId: string, ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!wanted.length) return;
  const { rows } = await client.query(`SELECT id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [companyId, wanted]);
  if (rows.length !== wanted.length) throw new FixedAssetError("One of the G/L accounts was not found.", 422);
}

const CATEGORY_SELECT = `
  SELECT c.id, c.code, c.name, c.icon, c.default_method,
         c.default_useful_life_years::float8 AS default_useful_life_years,
         c.default_residual_percent::float8 AS default_residual_percent,
         c.default_reducing_rate::float8 AS default_reducing_rate,
         c.asset_account_id, c.accum_depr_account_id, c.depr_expense_account_id,
         c.disposal_gain_account_id, c.disposal_loss_account_id, c.is_active,
         CONCAT_WS(' – ', a1.code, a1.name) AS asset_account_label,
         CONCAT_WS(' – ', a2.code, a2.name) AS accum_depr_account_label,
         CONCAT_WS(' – ', a3.code, a3.name) AS depr_expense_account_label,
         CONCAT_WS(' – ', a4.code, a4.name) AS disposal_gain_account_label,
         CONCAT_WS(' – ', a5.code, a5.name) AS disposal_loss_account_label,
         (SELECT COUNT(*)::int FROM fa_assets x WHERE x.category_id = c.id AND x.deleted_at IS NULL) AS asset_count
    FROM fa_categories c
    LEFT JOIN chart_of_accounts a1 ON a1.id = c.asset_account_id
    LEFT JOIN chart_of_accounts a2 ON a2.id = c.accum_depr_account_id
    LEFT JOIN chart_of_accounts a3 ON a3.id = c.depr_expense_account_id
    LEFT JOIN chart_of_accounts a4 ON a4.id = c.disposal_gain_account_id
    LEFT JOIN chart_of_accounts a5 ON a5.id = c.disposal_loss_account_id`;

export const FaSetupService = {
  /* ---------------------------------------------------------- locations / departments */

  async listItems(companyId: string, type: FaListType, opts: { search?: string; activeOnly?: boolean } = {}): Promise<FaListItem[]> {
    return query<FaListItem>(
      `SELECT id, list_type, code, name, is_active
         FROM fa_setup_lists
        WHERE company_id = $1 AND list_type = $2
          AND ($3::text = '' OR name ILIKE '%' || $3 || '%' OR code ILIKE '%' || $3 || '%')
          AND (NOT $4::boolean OR is_active)
        ORDER BY lower(name)`,
      [companyId, type, (opts.search ?? "").trim(), Boolean(opts.activeOnly)],
    );
  },

  async createItem(companyId: string, type: FaListType, raw: unknown): Promise<FaListItem> {
    const data = parse(faListItemSchema, raw);
    try {
      return await withTransaction(async (c) => {
        const { rows } = await c.query(
          `INSERT INTO fa_setup_lists (company_id, list_type, code, name, is_active)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, list_type, code, name, is_active`,
          [companyId, type, data.code, data.name, data.is_active],
        );
        return rows[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new FixedAssetError(`"${data.name}" is already in the ${FA_LIST_TYPES[type]} list.`, 409);
      throw e;
    }
  },

  async updateItem(companyId: string, type: FaListType, id: string, raw: unknown): Promise<FaListItem> {
    const data = parse(faListItemSchema, raw);
    try {
      return await withTransaction(async (c) => {
        const { rows } = await c.query(
          `UPDATE fa_setup_lists SET code = $4, name = $5, is_active = $6, updated_at = now()
            WHERE company_id = $1 AND list_type = $2 AND id = $3
            RETURNING id, list_type, code, name, is_active`,
          [companyId, type, id, data.code, data.name, data.is_active],
        );
        if (!rows.length) throw new FixedAssetError(`${FA_LIST_TYPES[type]} not found.`, 404);
        return rows[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new FixedAssetError(`"${data.name}" is already in the ${FA_LIST_TYPES[type]} list.`, 409);
      throw e;
    }
  },

  async deleteItem(companyId: string, type: FaListType, id: string): Promise<void> {
    await withTransaction(async (c) => {
      const used = await c.query(
        `SELECT 1 FROM fa_assets WHERE company_id = $1 AND (location_id = $2 OR department_id = $2) AND deleted_at IS NULL
         UNION ALL
         SELECT 1 FROM fa_transfers WHERE company_id = $1 AND $2 IN (from_location_id, to_location_id, from_department_id, to_department_id)
         LIMIT 1`,
        [companyId, id],
      );
      if (used.rows.length) {
        throw new FixedAssetError(`This ${FA_LIST_TYPES[type].toLowerCase()} is used by assets or transfers. Mark it inactive instead.`, 409);
      }
      const r = await c.query(`DELETE FROM fa_setup_lists WHERE company_id = $1 AND list_type = $2 AND id = $3`, [companyId, type, id]);
      if (!r.rowCount) throw new FixedAssetError(`${FA_LIST_TYPES[type]} not found.`, 404);
    });
  },

  /* ---------------------------------------------------------- settings */

  /** The company's Fixed Assets settings (defaults when none are saved). */
  async getSettings(companyId: string): Promise<FaSettings> {
    const rows = await query<FaSettings>(`SELECT first_depreciation_month FROM fa_settings WHERE company_id = $1`, [companyId]);
    return rows[0] ? { ...DEFAULT_SETTINGS, ...rows[0] } : { ...DEFAULT_SETTINGS };
  },

  async saveSettings(companyId: string, userId: string | null, raw: unknown): Promise<FaSettings> {
    const data = parse(faSettingsSchema, raw);
    await query(
      `INSERT INTO fa_settings (company_id, first_depreciation_month, updated_by, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (company_id) DO UPDATE SET first_depreciation_month = EXCLUDED.first_depreciation_month,
              updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [companyId, data.first_depreciation_month, userId],
    );
    return FaSetupService.getSettings(companyId);
  },

  /* ---------------------------------------------------------- categories */

  async listCategories(companyId: string, opts: { activeOnly?: boolean } = {}): Promise<FaCategory[]> {
    return query<FaCategory>(`${CATEGORY_SELECT} WHERE c.company_id = $1 AND (NOT $2::boolean OR c.is_active) ORDER BY lower(c.name)`, [
      companyId,
      Boolean(opts.activeOnly),
    ]);
  },

  async getCategory(client: PoolClient, companyId: string, id: string): Promise<FaCategory> {
    const { rows } = await client.query(`${CATEGORY_SELECT} WHERE c.company_id = $1 AND c.id = $2`, [companyId, id]);
    if (!rows.length) throw new FixedAssetError("Category not found.", 404);
    return rows[0];
  },

  async saveCategory(companyId: string, raw: unknown, id?: string): Promise<FaCategory> {
    const data = parse(faCategorySchema, raw);
    try {
      return await withTransaction(async (c) => {
        await checkAccounts(
          c,
          companyId,
          ACCOUNT_FIELDS.map((f) => data[f]),
        );
        const values = [
          data.code,
          data.name,
          data.icon,
          data.default_method,
          data.default_useful_life_years,
          data.default_residual_percent,
          data.default_reducing_rate,
          ...ACCOUNT_FIELDS.map((f) => data[f]),
          data.is_active,
        ];
        let categoryId = id;
        if (id) {
          const r = await c.query(
            `UPDATE fa_categories SET
               code = $3, name = $4, icon = $5, default_method = $6, default_useful_life_years = $7,
               default_residual_percent = $8, default_reducing_rate = $9,
               asset_account_id = $10, accum_depr_account_id = $11, depr_expense_account_id = $12,
               disposal_gain_account_id = $13, disposal_loss_account_id = $14, is_active = $15, updated_at = now()
             WHERE company_id = $1 AND id = $2`,
            [companyId, id, ...values],
          );
          if (!r.rowCount) throw new FixedAssetError("Category not found.", 404);
        } else {
          const r = await c.query(
            `INSERT INTO fa_categories (
               company_id, code, name, icon, default_method, default_useful_life_years, default_residual_percent,
               default_reducing_rate, asset_account_id, accum_depr_account_id, depr_expense_account_id,
               disposal_gain_account_id, disposal_loss_account_id, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
            [companyId, ...values],
          );
          categoryId = r.rows[0].id;
        }
        return FaSetupService.getCategory(c, companyId, categoryId!);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new FixedAssetError(`A category named "${data.name}" already exists.`, 409);
      throw e;
    }
  },

  async deleteCategory(companyId: string, id: string): Promise<void> {
    await withTransaction(async (c) => {
      const used = await c.query(`SELECT 1 FROM fa_assets WHERE company_id = $1 AND category_id = $2 LIMIT 1`, [companyId, id]);
      if (used.rows.length) throw new FixedAssetError("This category has assets. Mark it inactive instead.", 409);
      const r = await c.query(`DELETE FROM fa_categories WHERE company_id = $1 AND id = $2`, [companyId, id]);
      if (!r.rowCount) throw new FixedAssetError("Category not found.", 404);
    });
  },

  /* ---------------------------------------------------------- sub-categories */

  async listSubCategories(companyId: string, categoryId?: string | null): Promise<FaSubCategory[]> {
    return query<FaSubCategory>(
      `SELECT s.id, s.category_id, c.name AS category_name, s.name, s.is_active
         FROM fa_sub_categories s
         JOIN fa_categories c ON c.id = s.category_id
        WHERE s.company_id = $1 AND ($2::uuid IS NULL OR s.category_id = $2)
        ORDER BY lower(c.name), lower(s.name)`,
      [companyId, categoryId || null],
    );
  },

  async saveSubCategory(companyId: string, raw: unknown, id?: string): Promise<FaSubCategory> {
    const data = parse(faSubCategorySchema, raw);
    try {
      return await withTransaction(async (c) => {
        const cat = await c.query(`SELECT 1 FROM fa_categories WHERE company_id = $1 AND id = $2`, [companyId, data.category_id]);
        if (!cat.rows.length) throw new FixedAssetError("Category not found.", 422);
        const { rows } = id
          ? await c.query(
              `UPDATE fa_sub_categories SET category_id = $3, name = $4, is_active = $5, updated_at = now()
                WHERE company_id = $1 AND id = $2 RETURNING id, category_id, name, is_active`,
              [companyId, id, data.category_id, data.name, data.is_active],
            )
          : await c.query(
              `INSERT INTO fa_sub_categories (company_id, category_id, name, is_active)
               VALUES ($1, $2, $3, $4) RETURNING id, category_id, name, is_active`,
              [companyId, data.category_id, data.name, data.is_active],
            );
        if (!rows.length) throw new FixedAssetError("Sub-category not found.", 404);
        return rows[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new FixedAssetError(`"${data.name}" already exists in this category.`, 409);
      throw e;
    }
  },

  async deleteSubCategory(companyId: string, id: string): Promise<void> {
    await withTransaction(async (c) => {
      // Assets keep their category; the sub-category link is cleared (ON DELETE SET NULL)
      const r = await c.query(`DELETE FROM fa_sub_categories WHERE company_id = $1 AND id = $2`, [companyId, id]);
      if (!r.rowCount) throw new FixedAssetError("Sub-category not found.", 404);
    });
  },

  /* ---------------------------------------------------------- custodians (HR employees) */

  async listEmployees(companyId: string, search = ""): Promise<{ id: string; name: string; employee_code: string | null; department_name: string | null }[]> {
    return query(
      `SELECT e.id, ${EMPLOYEE_NAME} AS name, e.employee_code, d.name AS department_name
         FROM employees e
         LEFT JOIN hr_departments d ON d.id = e.department_id
        WHERE e.company_id = $1
          AND COALESCE(e.status, 'active') = 'active'
          AND ($2::text = '' OR ${EMPLOYEE_NAME} ILIKE '%' || $2 || '%' OR e.employee_code ILIKE '%' || $2 || '%')
        ORDER BY name
        LIMIT 200`,
      [companyId, search.trim()],
    );
  },
};
