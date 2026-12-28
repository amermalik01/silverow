// lib/hr/expense-policy.ts
// Expense amounts and limits, worked out the same way in the form and on the server.

import type { ExpenseCategory, LimitPeriod } from "@/types/hr/expense";

export const MAX_RECEIPT_MB = 8;

export const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function formatMoney(amount: number, currency: string, digits = 2): string {
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(digits)}`;
  }
}

/** "£50", or "£49.50" when there are pence. */
export const formatLimit = (amount: number, currency: string): string =>
  formatMoney(amount, currency, Number.isInteger(amount) ? 0 : 2);

/** "45p" for pounds, else "0.45 EUR". */
export function formatRate(rate: number, currency: string): string {
  if (currency === "GBP" && rate < 1) return `${Math.round(rate * 1000) / 10}p`;
  return formatMoney(rate, currency);
}

export interface PolicyLine {
  category_id: string;
  expense_date: string;
  nights: number | null;
  total: number;
}

/** What the same person already claimed on other claims. */
export interface OtherSpend {
  category_id: string;
  expense_date: string;
  total: number;
}

const PERIOD_WORDS: Record<LimitPeriod, string> = { day: "a day", night: "a night", month: "a month" };

export const limitText = (category: Pick<ExpenseCategory, "limit_amount" | "limit_period">, currency: string): string =>
  category.limit_amount === null
    ? "No limit"
    : `${formatLimit(category.limit_amount, currency)} ${PERIOD_WORDS[category.limit_period]}`;

/** For each line, the limit it goes over ("Over £50 a day"), or null. */
export function limitNotes(
  lines: PolicyLine[],
  categories: ExpenseCategory[],
  currency: string,
  others: OtherSpend[] = [],
): (string | null)[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const all: OtherSpend[] = [...lines, ...others];

  return lines.map((line) => {
    const category = byId.get(line.category_id);
    if (!category || category.limit_amount === null || category.kind === "mileage") return null;

    const length = category.limit_period === "month" ? 7 : 10;
    const spent =
      category.limit_period === "night"
        ? line.total / Math.max(1, line.nights ?? 1)
        : all
            .filter(
              (o) =>
                o.category_id === line.category_id &&
                o.expense_date.slice(0, length) === line.expense_date.slice(0, length),
            )
            .reduce((sum, o) => sum + o.total, 0);

    return roundMoney(spent) > category.limit_amount ? `Over ${limitText(category, currency)}` : null;
  });
}

export function needsReceipt(total: number, kind: ExpenseCategory["kind"] | undefined, receiptOver: number): boolean {
  return kind !== "mileage" && total > receiptOver;
}
