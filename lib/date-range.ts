// lib/date-range.ts
// Date ranges for dashboard filters: the presets ("This year", "Last 30 days"…), the dates they
// stand for and how a range is written out. Used with <DateRangeFilter />.

export type DateRangePreset =
  | "all"
  | "today"
  | "last7"
  | "last30"
  | "thisMonth"
  | "lastMonth"
  | "thisQuarter"
  | "thisYear"
  | "custom";

export type DateRange = {
  preset: DateRangePreset;
  /** yyyy-MM-dd, inclusive; null = open */
  from: string | null;
  to: string | null;
};

export const DATE_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "today", label: "Today" },
  { value: "last7", label: "Last 7 days" },
  { value: "last30", label: "Last 30 days" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "thisQuarter", label: "This quarter" },
  { value: "thisYear", label: "This year" },
];

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function rangeForPreset(preset: DateRangePreset): DateRange {
  const today = new Date();
  const y = today.getFullYear();
  const m = today.getMonth();

  const make = (from: Date, to: Date): DateRange => ({
    preset,
    from: toDateKey(from),
    to: toDateKey(to),
  });

  switch (preset) {
    case "today":
      return make(today, today);
    case "last7":
      return make(new Date(y, m, today.getDate() - 6), today);
    case "last30":
      return make(new Date(y, m, today.getDate() - 29), today);
    case "thisMonth":
      return make(new Date(y, m, 1), new Date(y, m + 1, 0));
    case "lastMonth":
      return make(new Date(y, m - 1, 1), new Date(y, m, 0));
    case "thisQuarter": {
      const q = Math.floor(m / 3) * 3;
      return make(new Date(y, q, 1), new Date(y, q + 3, 0));
    }
    case "thisYear":
      return make(new Date(y, 0, 1), new Date(y, 11, 31));
    default:
      return { preset: "all", from: null, to: null };
  }
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatRangeLabel(range: DateRange): string {
  if (!range.from && !range.to) return "All time";

  const fmt = (key: string) =>
    parseDateKey(key).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  if (range.from && range.to) {
    return range.from === range.to
      ? fmt(range.from)
      : `${fmt(range.from)} – ${fmt(range.to)}`;
  }

  return range.from ? `From ${fmt(range.from)}` : `Until ${fmt(range.to!)}`;
}

/** Short name for headings: "This year", "Last 7 days", or the dates of a custom range. */
export function rangeName(range: DateRange): string {
  return DATE_PRESETS.find((p) => p.value === range.preset)?.label ?? formatRangeLabel(range);
}
