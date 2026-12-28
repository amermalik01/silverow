// lib/validations/hr/expense.schema.ts

import { z } from "zod";

import { CATEGORY_KINDS, CLAIM_COLUMNS, LIMIT_PERIODS, PAY_BY } from "@/types/hr/expense";
import { LEAVE_COLORS } from "@/types/hr/leave";

const isoDate = z.iso.date("Pick a valid date");
const money = z.number("Enter an amount").min(0, "Amounts can't be below zero").max(1_000_000, "That amount is too large");
const pence = money.refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use at most two decimals");

export const expenseLineSchema = z.object({
  /** Made in the browser, so receipts can be matched to a new line. */
  id: z.guid(),
  expense_date: isoDate,
  category_id: z.guid("Choose a category for every line"),
  merchant: z.string().trim().min(1, "Say who was paid on every line").max(120),
  details: z.string().trim().max(300).default(""),
  nights: z.number().int().min(1).max(365).nullable().default(null),
  miles: z.number().positive("Enter the miles driven").max(20_000).nullable().default(null),
  net: pence,
  vat: pence,
});

export const expenseClaimSchema = z.object({
  employee_id: z.guid("Choose who the claim is for"),
  title: z.string().trim().min(1, "Give the claim a title").max(150),
  purpose: z.string().trim().max(2000).default(""),
  reference: z.string().trim().max(100).default(""),
  pay_by: z.enum(PAY_BY).default("bank_transfer"),
  lines: z
    .array(expenseLineSchema)
    .max(100, "A claim can have up to 100 lines")
    .refine((lines) => new Set(lines.map((l) => l.id)).size === lines.length, "Two lines have the same id"),
});

/** What the person claiming can do with a claim. */
export const claimActionSchema = z.object({ action: z.enum(["submit", "withdraw", "cancel", "restore"]) });

/** What the approver can do. "reopen" undoes an approval or rejection. */
export const claimDecisionSchema = z
  .object({
    action: z.enum(["approve", "reject", "reopen"]),
    note: z.string().trim().max(500).default(""),
  })
  .refine((v) => v.action !== "reject" || v.note !== "", { message: "Say why the claim is rejected", path: ["note"] });

const claimIds = z.array(z.guid()).min(1, "Choose at least one claim").max(500);

export const claimPaymentSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("pay"),
    claim_ids: claimIds,
    paid_on: isoDate,
    reference: z.string().trim().max(100).default(""),
  }),
  z.object({ action: z.literal("undo"), claim_ids: claimIds }),
]);

const year = z.coerce.number().int().min(2000).max(2100).optional();
const bound = z.union([z.number(), isoDate, z.literal("")]).optional();

/** The table's own column filters as JSON: { title: { value: "Leeds" }, total: { from: 50 }, ... } */
const claimColumnsSchema = z
  .string()
  .max(4000)
  .default("{}")
  .transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.addIssue({ code: "custom", message: "Those filters aren't valid" });
      return z.NEVER;
    }
  })
  .pipe(z.partialRecord(z.enum(CLAIM_COLUMNS), z.object({ value: z.string().trim().max(100).optional(), from: bound, to: bound })));

export const claimQuerySchema = z.object({
  /** The year of the spending. */
  year,
  /** The year it was paid back. */
  paid_year: year,
  search: z.string().trim().max(100).default(""),
  columns: claimColumnsSchema,
  sort: z.enum(CLAIM_COLUMNS).optional(),
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(20),
});

export const expenseCategorySchema = z
  .object({
    name: z.string().trim().min(1, "Give the category a name").max(60),
    color: z.enum(LEAVE_COLORS),
    kind: z.enum(CATEGORY_KINDS),
    mileage_rate: z.number().positive().max(100).nullable().default(null),
    limit_amount: pence.refine((n) => n > 0, "A limit has to be above zero").nullable().default(null),
    limit_period: z.enum(LIMIT_PERIODS),
    status: z.enum(["active", "inactive"]),
  })
  .refine((v) => v.kind !== "mileage" || v.mileage_rate !== null, {
    message: "Enter the rate paid for each mile",
    path: ["mileage_rate"],
  });

export const expenseSettingsSchema = z.object({
  receipt_over: pence,
  policy_notes: z.string().trim().max(3000).default(""),
});

export type ExpenseClaimInput = z.infer<typeof expenseClaimSchema>;
export type ClaimAction = z.infer<typeof claimActionSchema>["action"];
export type ClaimDecisionInput = z.infer<typeof claimDecisionSchema>;
export type ClaimPaymentInput = z.infer<typeof claimPaymentSchema>;
export type ClaimQuery = z.infer<typeof claimQuerySchema>;
export type ExpenseCategoryInput = z.infer<typeof expenseCategorySchema>;
export type ExpenseSettingsInput = z.infer<typeof expenseSettingsSchema>;
