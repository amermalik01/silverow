// app/components/portal/benefits/benefitSummary.ts
// What an employee's benefits add up to: how many are running and what the company pays for them.

import { addDays, format } from "date-fns";

import type { BenefitPeriod, BenefitStatus, EmployeeBenefit } from "@/types/hr/employee-profile";

/** A running benefit counts as "expiring soon" this many days before its end date. */
export const EXPIRING_DAYS = 30;

/** The status on a given day: a benefit past its end date has ended, even if HR hasn't changed it yet. */
export function benefitStatusOn(b: EmployeeBenefit, today: string): BenefitStatus {
  return b.end_date && b.end_date < today ? "ended" : b.status;
}

export function isExpiringSoon(b: EmployeeBenefit, today: string): boolean {
  const limit = format(addDays(new Date(`${today}T00:00:00`), EXPIRING_DAYS), "yyyy-MM-dd");
  return benefitStatusOn(b, today) === "active" && b.end_date !== null && b.end_date <= limit;
}

/** An amount as a cost per month. One-off payments aren't monthly, so they count as nothing here. */
function perMonth(amount: number, period: BenefitPeriod, workingDaysPerWeek: number): number {
  switch (period) {
    case "month":
      return amount;
    case "year":
      return amount / 12;
    case "day":
      return (amount * workingDaysPerWeek * 52) / 12;
    case "one_off":
      return 0;
  }
}

export interface BenefitTotals {
  assigned: number;
  active: number;
  pending: number;
  expiring: number;
  /** What the company pays for the active benefits. */
  monthly: number;
  annual: number;
  /** One-off company payments, such as a laptop; not part of the monthly value. */
  oneOff: number;
  /** What the employee pays towards the active benefits each month. */
  ownMonthly: number;
  hasDaily: boolean;
}

export function benefitTotals(benefits: EmployeeBenefit[], today: string, workingDaysPerWeek: number): BenefitTotals {
  const current = benefits.filter((b) => benefitStatusOn(b, today) !== "ended");
  const active = current.filter((b) => benefitStatusOn(b, today) === "active");
  const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

  const monthly = sum(active.map((b) => perMonth(b.company_contribution, b.company_period, workingDaysPerWeek)));

  return {
    assigned: current.length,
    active: active.length,
    pending: current.length - active.length,
    expiring: active.filter((b) => isExpiringSoon(b, today)).length,
    monthly,
    annual: monthly * 12,
    oneOff: sum(active.filter((b) => b.company_period === "one_off").map((b) => b.company_contribution)),
    ownMonthly: sum(active.map((b) => perMonth(b.employee_contribution, b.employee_period, workingDaysPerWeek))),
    hasDaily: active.some((b) => b.company_period === "day" && b.company_contribution > 0),
  };
}
