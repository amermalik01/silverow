// lib/import/values.ts
// Turning spreadsheet cells (always text) into real values. Safe to use on the server and in the browser.

/** Trimmed text, or null when the cell is empty. */
export function text(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

/** Yes/No cells. Empty gives `fallback`. */
export function yesNo(value: string | undefined, fallback = false): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return fallback;
  return v === "yes" || v === "y" || v === "true" || v === "1";
}

/** Numbers, allowing thousands commas and a leading currency sign. NaN when it isn't a number. */
export function number(value: string | undefined): number | null {
  const v = (value ?? "").trim().replace(/[,£$€\s]/g, "");
  if (!v) return null;
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : Number.NaN;
}

/** Dates written 2026-03-14 or 14/03/2026, as 2026-03-14. Undefined when it isn't a real date. */
export function isoDate(value: string | undefined): string | null | undefined {
  const v = (value ?? "").trim();
  if (!v) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  const uk = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  const parts = iso ? [iso[1], iso[2], iso[3]] : uk ? [uk[3], uk[2], uk[1]] : null;
  if (!parts) return undefined;
  const [y, m, d] = parts.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
