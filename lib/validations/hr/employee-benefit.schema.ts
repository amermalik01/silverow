// lib/validations/hr/employee-benefit.schema.ts
// Benefits and benefit notes sent from the employee Benefits tab.

import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date");
const period = z.enum(["day", "month", "year", "one_off"]);
const money = z.coerce.number().min(0, "Amounts can't be negative").max(9_999_999_999);

export const employeeBenefitSchema = z
  .object({
    benefit_type: z.enum([
      "mobile",
      "company_car",
      "health_insurance",
      "fuel_allowance",
      "meal_allowance",
      "laptop",
      "pension",
      "other",
    ]),
    name: z.string().trim().max(120).nullable().default(null),
    details: z.record(z.string().max(60), z.string().trim().max(255)).default({}),
    company_contribution: money.default(0),
    company_period: period.default("month"),
    employee_contribution: money.default(0),
    employee_period: period.default("month"),
    start_date: isoDate,
    end_date: isoDate.nullable().default(null),
    status: z.enum(["active", "pending", "ended"]).default("active"),
  })
  .refine((b) => !b.end_date || b.end_date >= b.start_date, {
    message: "End date can't be before the start date",
    path: ["end_date"],
  })
  .refine((b) => b.benefit_type !== "other" || !!b.name, {
    message: "Give the benefit a name",
    path: ["name"],
  });

export const employeeBenefitListSchema = z.array(employeeBenefitSchema).max(50);

export const employeeBenefitNoteSchema = z.object({
  body: z.string().trim().min(1, "Write a note first").max(2000),
});

export type EmployeeBenefitData = z.infer<typeof employeeBenefitSchema>;
