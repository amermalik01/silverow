// lib/fixed-assets/depreciation.ts
//
// Depreciation maths for Fixed Assets. No server imports, so the asset form can use the
// same functions as the depreciation runs, the asset's monthly figure and the schedule.
//
// Straight line: (cost − residual) / months of life, the same every month.
//
// Reducing balance: the annual rate is charged on the book value at the start of each
// depreciation year (12 months from the first depreciation month), and that year's charge
// is split equally over its 12 months. The 12th month takes the rounding difference, so
// each year comes to exactly book value × rate. When the rate is worked out from the life,
// the last month of the life takes the book value down to the residual value.
//
// Example: cost 2,000, residual 1,000, 3 years → rate 20.63%
//   Year 1: 2,000.00 × 20.63% = 412.60 → 34.38 a month (34.42 in month 12)
//   Year 2: 1,587.40 × 20.63% = 327.48 → 27.29 a month
//   Year 3: 1,259.92 × 20.63% = 259.92 → 21.66 a month → book value 1,000.00 after month 36

export type FaMethod = "STRAIGHT_LINE" | "REDUCING_BALANCE" | "NONE";

/** When depreciation starts for a new asset (Setup › Fixed Assets › Settings). */
export type FaFirstMonthRule = "PURCHASE_MONTH" | "NEXT_MONTH";

export const FA_FIRST_MONTH_LABELS: Record<FaFirstMonthRule, string> = {
  PURCHASE_MONTH: "Month of purchase (full month)",
  NEXT_MONTH: "Month after purchase",
};

export type DepreciationBasis = {
  method: FaMethod;
  cost: number;
  residual: number;
  usefulLifeYears: number;
  /** Annual % for reducing balance; when empty a rate is derived from life and residual. */
  reducingRate: number | null;
  /** Depreciated so far (opening + posted runs). */
  accumulated: number;
  /**
   * Straight line after a revaluation: the carrying amount at the revaluation and the months
   * left then. The monthly charge becomes (rebaseAmount − residual) / rebaseMonths.
   */
  rebaseAmount?: number | null;
  rebaseMonths?: number | null;
  /** Reducing balance: months from the first depreciation month to the month charged (0 = first month). */
  periodIndex?: number | null;
  /**
   * Reducing balance: the book value this depreciation year's charge is worked from, and the
   * period index it was measured at: the year's first posted month, or (after a revaluation
   * or for an asset brought in part-way through a year) its first posted month since then.
   * Leave empty when nothing has been posted this year: the month charged opens the year.
   */
  yearOpeningNbv?: number | null;
  yearOpeningIndex?: number | null;
};

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Month number of a date (YYYY-MM-DD or YYYY-MM): year × 12 + month − 1. */
export function monthIndex(date: string): number {
  const [y, m] = date.split("-").map(Number);
  return y * 12 + (m - 1);
}

/** Months from the first depreciation month to the month of `periodStart` (0 = first month). */
export function periodIndex(depreciationStartDate: string, periodStart: string): number {
  return monthIndex(periodStart) - monthIndex(depreciationStartDate);
}

/** First day of the month after `date` (YYYY-MM-DD). */
function firstOfNextMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** Default depreciation start date for a purchase date under the company's rule. */
export function firstDepreciationDate(purchaseDate: string, rule: FaFirstMonthRule): string {
  if (!purchaseDate) return purchaseDate;
  return rule === "NEXT_MONTH" ? firstOfNextMonth(purchaseDate) : purchaseDate;
}

/** Annual reducing-balance rate (%) that takes the cost down to the residual over the life. */
export function derivedReducingRate(cost: number, residual: number, usefulLifeYears: number): number {
  if (!(cost > 0) || !(usefulLifeYears > 0)) return 0;
  const life = Math.max(usefulLifeYears, 0.0833);
  const floor = Math.max(residual, cost * 0.01); // a zero residual would never be reached
  if (floor >= cost) return 0;
  return round2((1 - Math.pow(floor / cost, 1 / life)) * 100);
}

/** Annual reducing-balance rate (%): the given one, or the one worked out from the life. */
export function reducingRate(b: Pick<DepreciationBasis, "cost" | "residual" | "usefulLifeYears" | "reducingRate">): number {
  if (b.reducingRate && b.reducingRate > 0) return b.reducingRate;
  return derivedReducingRate(b.cost, b.residual, b.usefulLifeYears);
}

/** Depreciation for one month. Never takes the book value below the residual. */
export function monthlyDepreciation(b: DepreciationBasis): number {
  if (b.method === "NONE") return 0;
  const nbv = b.cost - b.accumulated;
  const room = round2(nbv - b.residual);
  if (room <= 0) return 0;
  let amount: number;
  if (b.method === "STRAIGHT_LINE") {
    if (b.rebaseMonths != null && b.rebaseAmount != null) {
      // Revalued: no months left means nothing more to depreciate
      amount = b.rebaseMonths > 0 ? (b.rebaseAmount - b.residual) / b.rebaseMonths : 0;
    } else {
      const months = Math.max(1, Math.round(b.usefulLifeYears * 12));
      amount = (b.cost - b.residual) / months;
    }
    return round2(Math.min(Math.max(0, amount), room));
  }

  const rate = reducingRate(b) / 100;
  const idx = Math.max(0, b.periodIndex ?? 0);
  const monthOfYear = idx % 12;
  const yearStart = idx - monthOfYear;
  let open = b.yearOpeningNbv;
  let openIdx = b.yearOpeningIndex;
  if (open == null || openIdx == null || openIdx < yearStart || openIdx > idx) {
    open = nbv;
    openIdx = idx;
  }
  // Months of this depreciation year charged from `open` (12 unless it opened part-way through)
  const months = 12 - (openIdx - yearStart);
  const yearCharge = round2((open * rate * months) / 12);
  amount = monthOfYear === 11 ? yearCharge - (open - nbv) : yearCharge / months;

  // A rate worked out from the life reaches the residual in the life's last month
  const derived = !(b.reducingRate && b.reducingRate > 0);
  const lifeMonths = Math.round(b.usefulLifeYears * 12);
  if (derived && lifeMonths > 0 && idx >= lifeMonths - 1) amount = room;

  return round2(Math.min(Math.max(0, amount), room));
}
