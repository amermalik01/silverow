// lib/validations/fixed-asset.schema.ts
// Fixed Assets: request validation (used by the services and the screens).

import { z } from "zod";

const uuid = z.uuid();
const optionalUuid = z
  .union([z.uuid(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = (max: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null));
const money = z.coerce.number().finite().nonnegative().transform((n) => Math.round(n * 100) / 100);
const date = z.iso.date();
const method = z.enum(["STRAIGHT_LINE", "REDUCING_BALANCE", "NONE"]);

/* ---------------------------------------------------------------- setup */

export const faListItemSchema = z.object({
  name: z.string().trim().min(1, "Please enter a name.").max(150),
  code: optionalText(30),
  is_active: z.boolean().optional().default(true),
});

export const faCategorySchema = z.object({
  code: optionalText(30),
  name: z.string().trim().min(1, "Please enter the category name.").max(150),
  icon: optionalText(60),
  default_method: method.default("STRAIGHT_LINE"),
  default_useful_life_years: z.coerce.number().positive("Useful life must be more than 0.").max(100).default(5),
  default_residual_percent: z.coerce.number().min(0).max(99.99).default(0),
  default_reducing_rate: z
    .union([z.coerce.number().positive().max(100), z.literal(""), z.null()])
    .optional()
    .transform((v) => (typeof v === "number" ? v : null)),
  asset_account_id: optionalUuid,
  accum_depr_account_id: optionalUuid,
  depr_expense_account_id: optionalUuid,
  disposal_gain_account_id: optionalUuid,
  disposal_loss_account_id: optionalUuid,
  is_active: z.boolean().optional().default(true),
});

export const faSubCategorySchema = z.object({
  category_id: uuid,
  name: z.string().trim().min(1, "Please enter a name.").max(150),
  is_active: z.boolean().optional().default(true),
});

/* ---------------------------------------------------------------- assets */

export const faAssetSchema = z
  .object({
    asset_no: optionalText(30),
    name: z.string().trim().min(1, "Asset Name is required.").max(200),
    category_id: z.uuid("Category is required."),
    sub_category_id: optionalUuid,
    location_id: z.uuid("Location is required."),
    department_id: optionalUuid,
    custodian_employee_id: optionalUuid,
    is_active: z.boolean().default(true),
    purchase_date: date,
    purchase_cost: money.refine((n) => n > 0, "Purchase Cost must be more than 0."),
    supplier_id: optionalUuid,
    invoice_no: optionalText(60),
    depreciation_method: method,
    useful_life_years: z.coerce.number().positive("Useful Life must be more than 0.").max(100),
    reducing_rate: z
      .union([z.coerce.number().positive().max(100), z.literal(""), z.null()])
      .optional()
      .transform((v) => (typeof v === "number" ? v : null)),
    residual_value: money.default(0),
    depreciation_start_date: date,
    opening_accumulated_depreciation: money.default(0),
    serial_no: optionalText(100),
    model: optionalText(100),
    registration_no: optionalText(50),
    remarks: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    if (v.residual_value >= v.purchase_cost) {
      ctx.addIssue({ code: "custom", path: ["residual_value"], message: "Residual Value must be less than the Purchase Cost." });
    }
    if (v.opening_accumulated_depreciation > v.purchase_cost - v.residual_value) {
      ctx.addIssue({
        code: "custom",
        path: ["opening_accumulated_depreciation"],
        message: "Opening depreciation cannot be more than the cost less the residual value.",
      });
    }
    if (v.depreciation_start_date < v.purchase_date) {
      ctx.addIssue({ code: "custom", path: ["depreciation_start_date"], message: "Depreciation cannot start before the Purchase Date." });
    }
  });

export type FaAssetInput = z.infer<typeof faAssetSchema>;

/* ---------------------------------------------------------------- depreciation */

export const faDepreciationRunSchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/, "Choose the period (month)."),
  posting_date: date.optional(),
  notes: optionalText(500),
  /** Post to the G/L straight after creating the run. */
  post: z.boolean().optional().default(false),
});

/* ---------------------------------------------------------------- transfers */

export const faTransferSchema = z
  .object({
    transfer_date: date,
    asset_id: uuid,
    to_location_id: optionalUuid,
    to_department_id: optionalUuid,
    to_custodian_id: optionalUuid,
    reason: z.string().trim().min(1, "Reason for Transfer is required.").max(250),
    notes: optionalText(2000),
  })
  .refine((v) => v.to_location_id || v.to_department_id || v.to_custodian_id, {
    message: "Choose a new location, department or custodian.",
    path: ["to_location_id"],
  });

/* ---------------------------------------------------------------- disposals */

export const faDisposalSchema = z.object({
  disposal_date: date,
  asset_id: uuid,
  disposal_type: z.enum(["SALE", "SCRAP", "WRITE_OFF", "DONATION", "TRADE_IN"]),
  disposal_to_party_id: optionalUuid,
  disposal_to_name: optionalText(200),
  disposal_value: money.default(0),
  proceeds_account_id: optionalUuid,
  notes: optionalText(2000),
  post: z.boolean().optional().default(false),
});

/* ---------------------------------------------------------------- revaluations */

export const FA_REVALUATION_METHODS = ["FAIR_VALUE", "MARKET_VALUE", "INDEXATION", "PROFESSIONAL_VALUATION"] as const;

export const faRevaluationSchema = z
  .object({
    revaluation_date: date,
    method: z.enum(FA_REVALUATION_METHODS).default("FAIR_VALUE"),
    surplus_account_id: uuid,
    pl_account_id: optionalUuid,
    remarks: optionalText(500),
    lines: z
      .array(
        z.object({
          asset_id: uuid,
          revalued_value: money,
        }),
      )
      .min(1, "Select at least one asset to revalue.")
      .max(500, "A revaluation can hold up to 500 assets."),
    post: z.boolean().optional().default(false),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.lines.forEach((l, i) => {
      if (seen.has(l.asset_id)) ctx.addIssue({ code: "custom", path: ["lines", i, "asset_id"], message: "An asset is listed twice." });
      seen.add(l.asset_id);
    });
  });

export type FaRevaluationInput = z.infer<typeof faRevaluationSchema>;

/** Field errors from a Zod error: { "purchase_cost": "Purchase Cost must be more than 0." } */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export type FaDisposalInput = z.infer<typeof faDisposalSchema>;
