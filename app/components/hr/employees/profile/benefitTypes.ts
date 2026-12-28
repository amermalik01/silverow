// app/components/hr/employees/profile/benefitTypes.ts
//
// The kinds of benefit an employee can be given, with the detail fields each one asks for.

import type { BenefitPeriod, BenefitStatus, BenefitType, EmployeeBenefit } from "@/types/hr/employee-profile";

import { formatMoney } from "./profileUi";

export type BenefitField = { key: string; label: string; placeholder: string };

export type BenefitTypeInfo = {
  type: BenefitType;
  label: string;
  icon: string;
  fields: BenefitField[];
  /** Period offered first for the company contribution. */
  period: BenefitPeriod;
};

const DESCRIPTION = (placeholder: string): BenefitField => ({ key: "description", label: "Description", placeholder });

export const BENEFIT_TYPES: BenefitTypeInfo[] = [
  {
    type: "mobile",
    label: "Mobile",
    icon: "tabler:device-mobile",
    period: "month",
    fields: [
      { key: "phone_number", label: "Phone Number", placeholder: "+44 7700 900456" },
      { key: "plan", label: "Plan", placeholder: "Business (Unlimited)" },
    ],
  },
  {
    type: "company_car",
    label: "Company Car",
    icon: "tabler:car",
    period: "month",
    fields: [
      { key: "make_model", label: "Make/Model", placeholder: "Toyota Corolla Hybrid" },
      { key: "registration", label: "Reg. No", placeholder: "HY26 ABC" },
    ],
  },
  {
    type: "health_insurance",
    label: "Health Insurance",
    icon: "lucide:heart-pulse",
    period: "month",
    fields: [
      { key: "provider", label: "Provider", placeholder: "Bupa" },
      { key: "plan", label: "Plan", placeholder: "Corporate Health" },
    ],
  },
  {
    type: "fuel_allowance",
    label: "Fuel Allowance",
    icon: "tabler:gas-station",
    period: "month",
    fields: [DESCRIPTION("Monthly Fuel Allowance")],
  },
  {
    type: "meal_allowance",
    label: "Meal Allowance",
    icon: "tabler:tools-kitchen-2",
    period: "day",
    fields: [DESCRIPTION("Daily Meal Allowance (Working Days)")],
  },
  {
    type: "laptop",
    label: "Laptop",
    icon: "tabler:device-laptop",
    period: "one_off",
    fields: [
      { key: "make_model", label: "Make/Model", placeholder: "Dell Latitude 5440" },
      { key: "serial", label: "Serial No.", placeholder: "SN-123456" },
    ],
  },
  {
    type: "pension",
    label: "Pension",
    icon: "tabler:coins",
    period: "month",
    fields: [
      { key: "provider", label: "Provider", placeholder: "NEST" },
      { key: "scheme", label: "Scheme", placeholder: "Workplace pension" },
    ],
  },
  {
    type: "other",
    label: "Other",
    icon: "tabler:gift",
    period: "month",
    fields: [DESCRIPTION("What the benefit covers")],
  },
];

export const benefitInfo = (type: BenefitType): BenefitTypeInfo =>
  BENEFIT_TYPES.find((b) => b.type === type) ?? BENEFIT_TYPES[BENEFIT_TYPES.length - 1];

/** Name shown in the table: the type, or the custom name for "Other". */
export const benefitName = (b: Pick<EmployeeBenefit, "benefit_type" | "name">): string =>
  b.benefit_type === "other" && b.name?.trim() ? b.name.trim() : benefitInfo(b.benefit_type).label;

/** Detail lines for the table, e.g. ["Phone Number: +44 …", "Plan: Business"]. A lone description shows as is. */
export function benefitDetailLines(b: Pick<EmployeeBenefit, "benefit_type" | "details">): string[] {
  const info = benefitInfo(b.benefit_type);
  const filled = info.fields.filter((f) => b.details[f.key]?.trim());
  if (filled.length === 1 && filled[0].key === "description") return [b.details.description.trim()];
  return filled.map((f) => `${f.label}: ${b.details[f.key].trim()}`);
}

export const PERIOD_OPTIONS: { value: BenefitPeriod; label: string; suffix: string }[] = [
  { value: "month", label: "Per month", suffix: " / month" },
  { value: "day", label: "Per day", suffix: " / day" },
  { value: "year", label: "Per year", suffix: " / year" },
  { value: "one_off", label: "One-off", suffix: " one-off" },
];

/** "£40.00 / month"; nothing paid shows as "£0.00". */
export function formatContribution(amount: number, period: BenefitPeriod, currency = "GBP"): string {
  if (!amount) return formatMoney(0, currency);
  const suffix = PERIOD_OPTIONS.find((p) => p.value === period)?.suffix ?? "";
  return `${formatMoney(amount, currency)}${suffix}`;
}

export const BENEFIT_STATUS_OPTIONS: { value: BenefitStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "ended", label: "Ended" },
];
