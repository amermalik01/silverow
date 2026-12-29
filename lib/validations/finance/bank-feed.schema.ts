// lib/validations/finance/bank-feed.schema.ts
// What the Bank Feed pages send.

import { z } from "zod";

const id = z.guid("Unknown record");
const optionalId = z.union([z.guid(), z.literal(""), z.null()]).transform((v) => v || null);
const date = z.iso.date("Enter a valid date");
const optionalDate = z.union([z.iso.date(), z.literal(""), z.null()]).transform((v) => v || null);
const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));
const column = z.union([z.string().trim().max(80), z.null()]).optional().transform((v) => (v ? v : null));
const money = z.coerce.number().finite().min(-999_999_999_999).max(999_999_999_999).transform((n) => Math.round(n * 100) / 100);

/* ------------------------------------------------------------------ import template */

export const importTemplateSchema = z
  .object({
    sheet: column,
    skip_rows: z.coerce.number().int().min(0).max(50).default(0),
    has_header: z.boolean().default(true),
    date_column: z.string().trim().min(1, "Choose the date column").max(80),
    date_format: z.enum(["auto", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]).default("auto"),
    description_column: z.string().trim().max(80).default(""),
    description_extra_column: column,
    reference_column: column,
    counterparty_column: column,
    bank_id_column: column,
    balance_column: column,
    amount_mode: z.enum(["single", "split"]).default("single"),
    amount_column: column,
    amount_sign: z.enum(["in_positive", "out_positive"]).default("in_positive"),
    money_in_column: column,
    money_out_column: column,
  })
  .superRefine((t, ctx) => {
    if (t.amount_mode === "single" && !t.amount_column) ctx.addIssue({ code: "custom", path: ["amount_column"], message: "Choose the amount column" });
    if (t.amount_mode === "split" && (!t.money_in_column || !t.money_out_column)) {
      ctx.addIssue({ code: "custom", path: ["money_in_column"], message: "Choose the money in and money out columns" });
    }
  });

/* ------------------------------------------------------------------ accounts */

export const accountSchema = z.object({
  name: z.string().trim().min(1, "Enter the account name").max(120),
  account_type: z.enum(["bank", "credit_card"]).default("bank"),
  gl_account_id: id,
  bank_account_id: optionalId.optional().transform((v) => v ?? null),
  bank_name: optionalText(120),
  account_mask: optionalText(40),
  currency: z.string().trim().toUpperCase().length(3, "Use a 3-letter currency code").default("GBP"),
  opening_balance: money.default(0),
  opening_balance_date: optionalDate.optional().transform((v) => v ?? null),
  is_active: z.boolean().default(true),
  notes: optionalText(2000),
  import_template: importTemplateSchema.nullable().optional(),
});
export type AccountInput = z.infer<typeof accountSchema>;

/* ------------------------------------------------------------------ settings */

export const settingsSchema = z.object({
  match_date_window: z.coerce.number().int().min(0, "0 to 90 days").max(90, "0 to 90 days"),
  amount_tolerance: z.coerce.number().min(0).max(1000),
  stale_after_days: z.coerce.number().int().min(1).max(365),
  suspense_account_id: optionalId,
  notify_emails: optionalText(500),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

/* ------------------------------------------------------------------ lines */

export const matchSchema = z.object({
  gl_entry_ids: z.array(z.string().trim().min(1).max(64)).min(1, "Choose at least one ledger entry").max(50),
});

export const ignoreSchema = z.object({
  reason: z.string().trim().min(1, "Say why the line is ignored").max(300),
});

export const entrySchema = z
  .object({
    kind: z.enum(["receipt", "payment", "journal"]),
    party_id: optionalId.optional().transform((v) => v ?? null),
    party_name: optionalText(200),
    gl_account_id: optionalId.optional().transform((v) => v ?? null),
    posting_date: date,
    description: z.string().trim().min(1, "Enter a description").max(250),
    reference: optionalText(100),
  })
  .superRefine((e, ctx) => {
    if (e.kind === "journal" && !e.gl_account_id) ctx.addIssue({ code: "custom", path: ["gl_account_id"], message: "Choose the G/L account" });
    if (e.kind !== "journal" && !e.party_id) {
      ctx.addIssue({ code: "custom", path: ["party_id"], message: e.kind === "receipt" ? "Choose the customer" : "Choose the supplier" });
    }
  });
export type EntryInput = z.infer<typeof entrySchema>;

export const rejectSchema = z.object({ reason: optionalText(300) });

/* ------------------------------------------------------------------ reconciliations */

export const reconciliationCreateSchema = z.object({
  account_id: id,
  statement_date: date,
  closing_balance: money,
  notes: optionalText(1000),
});

export const reconciliationUpdateSchema = z.object({
  statement_date: date.optional(),
  closing_balance: money.optional(),
  notes: optionalText(1000),
  /** Ticks: G/L entries to clear (true) or take off (false). */
  toggle: z
    .array(z.object({ gl_entry_id: z.string().trim().min(1).max(64), cleared: z.boolean() }))
    .max(2000)
    .optional(),
  /** Tick every G/L entry that is matched to a bank line, up to the statement date. */
  clear_matched: z.boolean().optional(),
});

/* ------------------------------------------------------------------ tables */

const columnFilter = z.object({
  value: z.string().trim().max(100).optional(),
  from: z.string().trim().max(30).optional(),
  to: z.string().trim().max(30).optional(),
});

export function tableQuerySchema<C extends readonly [string, ...string[]]>(columns: C, defaultSort: C[number]) {
  return z.object({
    search: z.string().trim().max(100).default(""),
    account_id: z.guid().optional(),
    status: z.string().trim().max(30).optional(),
    import_id: z.guid().optional(),
    columns: z
      .string()
      .max(4000)
      .default("{}")
      .transform((t, ctx): unknown => {
        try {
          return JSON.parse(t);
        } catch {
          ctx.addIssue({ code: "custom", message: "Not valid JSON" });
          return z.NEVER;
        }
      })
      .pipe(z.partialRecord(z.enum(columns), columnFilter)),
    sort: z.enum(columns).default(defaultSort as never),
    dir: z.enum(["asc", "desc"]).default("desc"),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(5).max(200).default(25),
  });
}

export type ColumnFilters = Partial<Record<string, { value?: string; from?: string; to?: string }>>;
export type TableQueryInput = {
  search: string;
  account_id?: string;
  status?: string;
  import_id?: string;
  columns: ColumnFilters;
  sort: string;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
};
