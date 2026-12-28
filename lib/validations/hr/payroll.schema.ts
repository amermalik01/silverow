// lib/validations/hr/payroll.schema.ts
// What the Payroll pages send.

import { z } from "zod";

import { NI_CATEGORIES } from "@/lib/hr/payroll/paye";
import { PAYROLL_ACCOUNT_KEYS } from "@/types/hr/payroll";

const id = z.guid("Unknown record");
const optionalId = z.union([z.guid(), z.literal(""), z.null()]).transform((v) => v || null);
const date = z.iso.date("Enter a valid date");
const optionalDate = z.union([z.iso.date(), z.literal(""), z.null()]).transform((v) => v || null);
const money = z.coerce.number("Enter an amount").min(-1_000_000_000).max(1_000_000_000);
const rate = z.coerce.number("Enter a rate").min(0, "Can't be below 0").max(100, "Can't be above 100");
const text = (max: number) => z.union([z.string().trim().max(max), z.null()]).transform((v) => v || null);
const frequency = z.enum(["monthly", "weekly"], "Choose the pay frequency");

export const payrollIdSchema = id;

export const payrollSettingsSchema = z.object({
  default_pay_frequency: frequency,
  pay_day: z.coerce.number().int().min(1).max(31),
  paye_reference: text(40),
  accounts_office_reference: text(40),
  employment_allowance: z.boolean(),
  ...Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, optionalId])),
}) as unknown as z.ZodType<import("@/types/hr/payroll").PayrollSettings>;

const band = z.object({ upTo: z.union([z.coerce.number().positive(), z.null()]), rate });

export const taxYearSchema = z.object({
  tax_year: z.string().regex(/^\d{4}-\d{2}$/, "Tax year like 2026-27"),
  personal_allowance: money,
  basic_rate_limit: money,
  higher_rate_limit: money,
  basic_rate: rate,
  higher_rate: rate,
  additional_rate: rate,
  scottish_bands: z.array(band).min(1).max(10),
  ni_lower_earnings_limit: money,
  ni_primary_threshold: money,
  ni_secondary_threshold: money,
  ni_upper_earnings_limit: money,
  ni_upper_secondary_threshold: money,
  ni_freeport_upper_threshold: money,
  ni_employee_main_rate: rate,
  ni_employee_reduced_rate: rate,
  ni_employee_deferred_rate: rate,
  ni_employee_upper_rate: rate,
  ni_employer_rate: rate,
  employment_allowance: money,
  student_loan_thresholds: z.object({ plan1: money, plan2: money, plan4: money, plan5: money }).partial(),
  student_loan_rate: rate,
  postgrad_loan_threshold: money,
  postgrad_loan_rate: rate,
  pension_lower_limit: money,
  pension_upper_limit: money,
});

export const payElementSchema = z.object({
  code: z.string().trim().min(1, "Enter a code").max(20).regex(/^[A-Za-z0-9_-]+$/, "Letters, numbers, - and _ only"),
  name: z.string().trim().min(1, "Enter a name").max(80),
  kind: z.enum(["earning", "deduction"]),
  calculation: z.enum(["fixed", "percent_of_basic", "hours"]),
  default_amount: money,
  taxable: z.boolean(),
  niable: z.boolean(),
  pensionable: z.boolean(),
  gl_account_id: optionalId,
  is_active: z.boolean(),
  sort_order: z.coerce.number().int().min(0).max(9999),
  description: text(300),
});

const employeeElementSchema = z.object({
  id: z.guid().optional(),
  pay_element_id: id,
  amount: money,
  quantity: z.union([z.coerce.number().min(0), z.null()]),
  start_date: optionalDate,
  end_date: optionalDate,
  notes: text(200),
});

export const payrollProfileSchema = z.object({
  payroll_enabled: z.boolean(),
  profile: z.object({
    pay_frequency: frequency,
    tax_code: z.string().trim().min(2, "Enter the tax code").max(12),
    week1_month1: z.boolean(),
    ni_category: z.enum(NI_CATEGORIES, "Choose the NI category letter"),
    is_director: z.boolean(),
    student_loan_plan: z.enum(["none", "plan1", "plan2", "plan4", "plan5"]),
    postgrad_loan: z.boolean(),
    pension_scheme: z.enum(["none", "relief_at_source", "net_pay", "salary_sacrifice"]),
    pension_basis: z.enum(["qualifying", "total"]),
    employee_pension_rate: z.union([rate, z.null()]),
    employer_pension_rate: z.union([rate, z.null()]),
    payment_method: z.enum(["bank", "cash", "cheque"]),
    starter_declaration: z.union([z.enum(["A", "B", "C"]), z.null()]),
    previous_pay_ytd: money,
    previous_tax_ytd: money,
    previous_tax_year: z.union([z.string().regex(/^\d{4}-\d{2}$/), z.literal(""), z.null()]).transform((v) => v || null),
    notes: text(1000),
  }),
  elements: z.array(employeeElementSchema).max(100),
});

export const payRunCreateSchema = z
  .object({
    pay_frequency: frequency,
    period_start: date,
    period_end: date,
    pay_date: date,
    notes: text(500),
  })
  .refine((v) => v.period_end >= v.period_start, { message: "The period ends before it starts", path: ["period_end"] });

export const payRunUpdateSchema = z.object({ pay_date: date.optional(), notes: text(500).optional() });

export const payRunActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("calculate") }),
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reopen") }),
  z.object({ action: z.literal("pay"), reference: text(60).optional() }),
  z.object({ action: z.literal("unpay") }),
]);

export const addEmployeesSchema = z.object({ employee_ids: z.array(id).min(1).max(500) });

export const payslipEditSchema = z.object({
  basic_pay: z.union([money, z.null()]),
  notes: text(500),
  adhoc: z
    .array(
      z.object({
        pay_element_id: optionalId,
        kind: z.enum(["earning", "deduction"]),
        name: z.string().trim().min(1, "Name each line").max(80),
        quantity: z.union([z.coerce.number().min(0), z.null()]),
        rate: z.union([money, z.null()]),
        amount: money,
        taxable: z.boolean(),
        niable: z.boolean(),
        pensionable: z.boolean(),
      }),
    )
    .max(50),
});

/* Table queries (search, sort, column filters as JSON, page) */

const columnFilter = z.object({
  value: z.string().trim().max(100).optional(),
  from: z.string().trim().max(30).optional(),
  to: z.string().trim().max(30).optional(),
});

export function tableQuerySchema<C extends readonly [string, ...string[]]>(columns: C, defaultSort: C[number]) {
  return z.object({
    search: z.string().trim().max(100).default(""),
    tax_year: z.string().regex(/^\d{4}-\d{2}$/).optional(),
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
    pageSize: z.coerce.number().int().min(5).max(100).default(20),
  });
}
