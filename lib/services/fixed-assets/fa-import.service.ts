// lib/services/fixed-assets/fa-import.service.ts
//
// Asset Register › Import: one "Assets" sheet saved through the same create / update rules as
// the asset form, in one transaction (all rows or none, see data-migration/shared.ts).
//
//   * Asset No. filled in and already used → that asset is updated (empty cells keep what is saved;
//     cost and depreciation settings stay as they are once depreciation is posted)
//   * Asset No. filled in and new → the asset is added with that number, and the company's
//     Fixed Asset number series moves past it so later numbers don't clash
//   * Asset No. empty → the asset is added with the next number of the series
//   * Empty depreciation cells use the category's defaults
// Everything is looked up within the signed-in company only.

import type { PoolClient } from "pg";

import { EMPLOYEE_NAME } from "@/lib/services/hr/hr-scope";
import { checkRows, normalise } from "@/lib/import/check";
import { isoDate, number, text, yesNo } from "@/lib/import/values";
import { FA_COL, FA_IMPORT_SHEET, FA_IMPORT_TARGET, FA_METHOD_WORDS, faImportTemplate } from "@/lib/import/templates/fixed-assets";
import { moveNumberSeriesPast, RowError, runAllOrNothing, type ImportRunEvents, type ImportUser, type Values } from "@/lib/services/data-migration/shared";
import type { FaDepreciationMethod } from "@/types/fixed-asset";
import type { ImportResult, ImportRow } from "@/types/import";

import { FaAssetService } from "./fa-asset.service";
import { ensureFaSequences, firstDepreciationDate, FixedAssetError, type FaActor } from "./fa-common";
import { FaSetupService } from "./fa-setup.service";
import { ensureFixedAssetSchema, FA_SEQUENCES } from "./fa-schema";

export const FA_IMPORT_TARGETS = [FA_IMPORT_TARGET] as const;

const METHOD_BY_WORD: Record<string, FaDepreciationMethod> = {
  "straight line": "STRAIGHT_LINE",
  "reducing balance": "REDUCING_BALANCE",
  "not depreciated": "NONE",
};

type Category = {
  id: string;
  name: string;
  default_method: FaDepreciationMethod;
  default_useful_life_years: number;
  default_residual_percent: number;
  default_reducing_rate: number | null;
};

const lower = (v: string) => v.trim().toLowerCase();

/** Company setup loaded once per import, matched on name or code ignoring case. */
class Lookups {
  private categories?: Map<string, Category>;
  private subCategories?: Map<string, string>;
  private lists = new Map<string, Map<string, string>>();
  private employees?: Map<string, string>;
  private suppliers?: Map<string, string>;

  constructor(
    private client: PoolClient,
    private companyId: string,
  ) {}

  async category(value: string): Promise<Category> {
    if (!this.categories) {
      const { rows } = await this.client.query<Category & { code: string | null }>(
        `SELECT id, name, code, default_method, default_useful_life_years::float8 AS default_useful_life_years,
                default_residual_percent::float8 AS default_residual_percent, default_reducing_rate::float8 AS default_reducing_rate
           FROM fa_categories WHERE company_id = $1`,
        [this.companyId],
      );
      this.categories = new Map();
      for (const r of rows) {
        if (r.code?.trim()) this.categories.set(lower(r.code), r);
        this.categories.set(lower(r.name), r);
      }
    }
    const found = this.categories.get(lower(value));
    if (!found) throw new RowError(`Category "${value}" isn't set up. Add it in Setup › Fixed Assets › Categories.`);
    return found;
  }

  async subCategory(categoryId: string, value: string): Promise<string> {
    if (!this.subCategories) {
      const { rows } = await this.client.query<{ id: string; category_id: string; name: string }>(
        `SELECT id, category_id, name FROM fa_sub_categories WHERE company_id = $1`,
        [this.companyId],
      );
      this.subCategories = new Map(rows.map((r) => [`${r.category_id}|${lower(r.name)}`, r.id]));
    }
    const found = this.subCategories.get(`${categoryId}|${lower(value)}`);
    if (!found) throw new RowError(`Sub Category "${value}" isn't set up under this category. Add it in Setup › Fixed Assets › Sub Categories.`);
    return found;
  }

  async listItem(type: "locations" | "departments", value: string): Promise<string> {
    let map = this.lists.get(type);
    if (!map) {
      const { rows } = await this.client.query<{ id: string; code: string | null; name: string }>(
        `SELECT id, code, name FROM fa_setup_lists WHERE company_id = $1 AND list_type = $2`,
        [this.companyId, type],
      );
      map = new Map();
      for (const r of rows) {
        if (r.code?.trim()) map.set(lower(r.code), r.id);
        map.set(lower(r.name), r.id);
      }
      this.lists.set(type, map);
    }
    const found = map.get(lower(value));
    const label = type === "locations" ? "Location" : "Department";
    if (!found) throw new RowError(`${label} "${value}" isn't set up. Add it in Setup › Fixed Assets › ${label}s.`);
    return found;
  }

  async employee(value: string): Promise<string> {
    if (!this.employees) {
      const { rows } = await this.client.query<{ id: string; code: string | null; name: string | null }>(
        `SELECT e.id, e.employee_code AS code, ${EMPLOYEE_NAME} AS name FROM employees e WHERE e.company_id = $1`,
        [this.companyId],
      );
      this.employees = new Map();
      for (const r of rows) {
        if (r.name?.trim()) this.employees.set(lower(r.name), r.id);
        if (r.code?.trim()) this.employees.set(lower(r.code), r.id);
      }
    }
    const found = this.employees.get(lower(value));
    if (!found) throw new RowError(`Custodian "${value}" doesn't match an employee code or name.`);
    return found;
  }

  async supplier(value: string): Promise<string> {
    if (!this.suppliers) {
      const { rows } = await this.client.query<{ id: string; code: string | null; name: string | null }>(
        `SELECT id, supplier_code AS code, name FROM parties WHERE company_id = $1 AND (is_supplier = true OR supplier_code IS NOT NULL)`,
        [this.companyId],
      );
      this.suppliers = new Map();
      for (const r of rows) {
        if (r.name?.trim()) this.suppliers.set(lower(r.name), r.id);
        if (r.code?.trim()) this.suppliers.set(lower(r.code), r.id);
      }
    }
    const found = this.suppliers.get(lower(value));
    if (!found) throw new RowError(`Supplier "${value}" doesn't match a supplier code or name.`);
    return found;
  }
}

/* ------------------------------------------------------------------ cells */

function requiredText(v: Values, label: string): string {
  const value = text(v[label]);
  if (!value) throw new RowError(`${label} is empty`);
  return value;
}

function num(v: Values, label: string): number | null {
  const value = number(v[label]);
  if (Number.isNaN(value)) throw new RowError(`${label} "${v[label]}" isn't a number`);
  if (value !== null && value < 0) throw new RowError(`${label} can't be below 0`);
  return value;
}

function day(v: Values, label: string): string | null {
  const value = isoDate(v[label]);
  if (value === undefined) throw new RowError(`${label} "${v[label]}" isn't a date (use 2026-03-14)`);
  return value;
}

/* ------------------------------------------------------------------ import */

export async function importFixedAssetRows(
  target: (typeof FA_IMPORT_TARGETS)[number],
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
  /** canEdit: the user may change existing assets (Fixed Assets → Edit). */
  options: { canEdit: boolean } = { canEdit: false },
): Promise<ImportResult> {
  // The same cell checks the page ran (types, lengths, required columns, allowed words)
  const cellProblems = checkRows(rows, faImportTemplate());
  if (cellProblems.length) return { status: "rejected", problems: cellProblems };

  await ensureFixedAssetSchema();
  await ensureFaSequences(user.companyId);
  const actor: FaActor = { companyId: user.companyId, userId: user.userId, userName: user.userName };
  // No start date in the file: the company's rule (Setup › Fixed Assets › Settings)
  const { first_depreciation_month: firstMonth } = await FaSetupService.getSettings(user.companyId);
  const assetRows = rows.filter((r) => normalise(r.sheet) === normalise(FA_IMPORT_SHEET));

  return runAllOrNothing(target, assetRows, events, (client) => {
    const lookups = new Lookups(client, user.companyId);
    const seenNos = new Map<string, number>();
    const typedNos: string[] = [];

    return {
      save: async (row) => {
        const v = row.values;
        const assetNo = text(v[FA_COL.assetNo]);
        if (assetNo) {
          const first = seenNos.get(assetNo.toUpperCase());
          if (first) throw new RowError(`Asset No. ${assetNo} is also on row ${first}; each asset can appear once`);
          seenNos.set(assetNo.toUpperCase(), row.rowNumber);
        }

        const existing = assetNo
          ? (
              await client.query<{ id: string }>(
                `SELECT id FROM fa_assets WHERE company_id = $1 AND upper(asset_no) = upper($2) AND deleted_at IS NULL`,
                [user.companyId, assetNo],
              )
            ).rows[0]
          : undefined;
        if (existing && !options.canEdit) {
          throw new RowError(`Asset No. ${assetNo} already exists, and you don't have permission to change existing assets`);
        }
        const old = existing ? await FaAssetService.getOne(client, user.companyId, existing.id) : null;

        /* Reference columns: a filled cell must match; an empty one keeps what is saved */
        const category = await lookups.category(requiredText(v, FA_COL.category));
        const subText = text(v[FA_COL.subCategory]);
        const deptText = text(v[FA_COL.department]);
        const custText = text(v[FA_COL.custodian]);
        const suppText = text(v[FA_COL.supplier]);

        const cost = num(v, FA_COL.purchaseCost);
        if (cost === null || cost <= 0) throw new RowError(`${FA_COL.purchaseCost} must be more than 0`);
        const purchaseDate = day(v, FA_COL.purchaseDate);
        if (!purchaseDate) throw new RowError(`${FA_COL.purchaseDate} is empty`);

        const methodWord = text(v[FA_COL.method]);
        const method: FaDepreciationMethod = methodWord
          ? (METHOD_BY_WORD[lower(methodWord)] ??
            (() => {
              throw new RowError(`${FA_COL.method} "${methodWord}" should be one of: ${FA_METHOD_WORDS.join(", ")}`);
            })())
          : (old?.depreciation_method ?? category.default_method);

        const life = num(v, FA_COL.life) ?? old?.useful_life_years ?? category.default_useful_life_years;
        const rate = num(v, FA_COL.rate) ?? old?.reducing_rate ?? category.default_reducing_rate;
        const residual = num(v, FA_COL.residual) ?? old?.residual_value ?? Math.round(cost * (Number(category.default_residual_percent) || 0)) / 100;
        const startDate = day(v, FA_COL.startDate) ?? old?.depreciation_start_date ?? firstDepreciationDate(purchaseDate, firstMonth);
        const opening = num(v, FA_COL.opening) ?? old?.opening_accumulated_depreciation ?? 0;
        const activeText = text(v[FA_COL.active]);

        const payload = {
          asset_no: assetNo ?? old?.asset_no ?? "",
          name: requiredText(v, FA_COL.name),
          category_id: category.id,
          sub_category_id: subText ? await lookups.subCategory(category.id, subText) : old?.category_id === category.id ? old.sub_category_id : null,
          location_id: await lookups.listItem("locations", requiredText(v, FA_COL.location)),
          department_id: deptText ? await lookups.listItem("departments", deptText) : (old?.department_id ?? null),
          custodian_employee_id: custText ? await lookups.employee(custText) : (old?.custodian_employee_id ?? null),
          is_active: activeText ? yesNo(activeText, true) : (old?.is_active ?? true),
          purchase_date: purchaseDate,
          purchase_cost: cost,
          supplier_id: suppText ? await lookups.supplier(suppText) : (old?.supplier_id ?? null),
          invoice_no: text(v[FA_COL.invoiceNo]) ?? old?.invoice_no ?? null,
          depreciation_method: method,
          useful_life_years: method === "NONE" ? life || 1 : life,
          reducing_rate: method === "REDUCING_BALANCE" ? rate : null,
          residual_value: residual,
          depreciation_start_date: startDate < purchaseDate ? purchaseDate : startDate,
          opening_accumulated_depreciation: opening,
          serial_no: text(v[FA_COL.serial]) ?? old?.serial_no ?? null,
          model: text(v[FA_COL.model]) ?? old?.model ?? null,
          registration_no: text(v[FA_COL.registration]) ?? old?.registration_no ?? null,
          remarks: text(v[FA_COL.remarks]) ?? old?.remarks ?? null,
        };

        try {
          if (old) {
            // Posted depreciation fixes the financial settings: keep them as saved
            if (old.last_depreciation_date) {
              Object.assign(payload, {
                purchase_cost: old.purchase_cost,
                residual_value: old.residual_value,
                depreciation_method: old.depreciation_method,
                useful_life_years: old.useful_life_years,
                reducing_rate: old.reducing_rate,
                depreciation_start_date: old.depreciation_start_date,
                opening_accumulated_depreciation: old.opening_accumulated_depreciation,
                purchase_date: old.purchase_date,
              });
            }
            await FaAssetService.updateWith(client, actor, old.id, payload);
          } else {
            await FaAssetService.createWith(client, actor, payload);
            if (assetNo) typedNos.push(assetNo);
          }
        } catch (error) {
          if (error instanceof FixedAssetError) throw new RowError(error.message);
          throw error;
        }
      },
      rowFailed: (row) => {
        const assetNo = text(row.values[FA_COL.assetNo]);
        if (assetNo) {
          const i = typedNos.indexOf(assetNo);
          if (i >= 0) typedNos.splice(i, 1);
        }
      },
      finish: async () => {
        await moveNumberSeriesPast(client, user.companyId, FA_SEQUENCES.asset.module, typedNos);
      },
    };
  });
}
