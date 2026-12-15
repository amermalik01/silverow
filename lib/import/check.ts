// lib/import/check.ts
// Checks every cell of every row against its template, in plain words.
// Used in the browser before importing and again on the server, so nothing unchecked is saved.

import { EMAIL_PATTERN, isoDate } from "@/lib/import/values";
import {
  MAX_CELL_LENGTH,
  type ImportColumn,
  type ImportRow,
  type ImportRowProblem,
  type ImportSheet,
  type ImportTemplate,
} from "@/types/import";

const YES_NO = new Set(["yes", "no", "y", "n", "true", "false", "1", "0"]);

/** Matches sheet names and headers the way people type them: no capitals, spaces or punctuation. */
export const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9%]/g, "");

/** The template sheet a row belongs to. */
export function sheetOf(template: ImportTemplate, name: string): ImportSheet | undefined {
  return template.sheets.find((s) => normalise(s.name) === normalise(name));
}

/** Every column of every sheet, e.g. for a quick count. */
export const allColumns = (template: ImportTemplate) => template.sheets.flatMap((s) => s.columns);

function cellProblem(column: ImportColumn, value: string): string | null {
  if (!value) return column.required ? `${column.label} is empty` : null;

  const max = column.maxLength ?? MAX_CELL_LENGTH;
  if (value.length > max) {
    return `${column.label} is too long: ${value.length.toLocaleString()} characters, ${max.toLocaleString()} at most`;
  }

  if (column.options && !column.options.some((o) => o.toLowerCase() === value.toLowerCase())) {
    return `${column.label} "${value}" should be one of: ${column.options.join(", ")}`;
  }

  switch (column.kind) {
    case "number":
      return Number.isFinite(Number(value.replace(/[,£$€\s]/g, ""))) ? null : `${column.label} "${value}" isn't a number`;
    case "date":
      return isoDate(value) ? null : `${column.label} "${value}" isn't a date (use 2026-03-14)`;
    case "email":
      return EMAIL_PATTERN.test(value) ? null : `${column.label} "${value}" isn't an email address`;
    case "yesno":
      return YES_NO.has(value.toLowerCase()) ? null : `${column.label} should be Yes or No`;
    default:
      return null;
  }
}

/** Every problem in a row, joined into one readable line. Empty array = every row is fine. */
export function checkRows(rows: ImportRow[], template: ImportTemplate): ImportRowProblem[] {
  const problems: ImportRowProblem[] = [];

  rows.forEach((row) => {
    const sheet = sheetOf(template, row.sheet);
    if (!sheet) {
      problems.push({ sheet: row.sheet, rowNumber: row.rowNumber, message: `The "${row.sheet}" sheet isn't part of this template` });
      return;
    }
    const found = sheet.columns
      .map((c) => cellProblem(c, row.values[c.label] ?? ""))
      .filter((p): p is string => p !== null);
    if (found.length) problems.push({ sheet: sheet.name, rowNumber: row.rowNumber, message: found.join("; ") });
  });

  return problems;
}

/** "Rows 4, 9 and 12" / "Row 4" / "Rows 4, 9, 12 and 37 more". */
export function rowList(rowNumbers: number[], show = 8): string {
  if (rowNumbers.length === 1) return `Row ${rowNumbers[0]}`;
  const shown = rowNumbers.slice(0, show);
  const rest = rowNumbers.length - shown.length;
  if (rest > 0) return `Rows ${shown.join(", ")} and ${rest.toLocaleString()} more`;
  return `Rows ${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}
