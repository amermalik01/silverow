// lib/utils/energy-site-dates.ts
//
// Energy sites: the service period starts six months after the Commissioning Date.

export const SERVICE_START_OFFSET_MONTHS = 6;

/** "YYYY-MM-DD" plus whole months; the day is capped at the month's last day (31 Aug + 6 -> 28/29 Feb). */
export function addMonthsIso(iso: string, months: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return "";
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12; // 0-11
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(Number(m[3]), lastDay);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Service Start Date for a Commissioning Date ("" when there is none). */
export const serviceStartFrom = (commissioningDate: string | null | undefined): string =>
  commissioningDate ? addMonthsIso(commissioningDate, SERVICE_START_OFFSET_MONTHS) : "";
