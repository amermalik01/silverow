// lib/migration/xlsx.parser.ts
//
// Reads the first sheet of an .xlsx / .xls / .csv file into rows keyed by the header text.
// Blank rows are left out; each row keeps its Excel row number in `__row` so errors point
// at the right line of the user's file.

import * as XLSX from "xlsx";

import { MigrationError, type MigrationRow } from "./migration.types";

export const MAX_IMPORT_ROWS = 1000;

export function parseXlsx(buffer: Buffer): { rows: MigrationRow[]; headers: string[] } {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  } catch {
    throw new MigrationError("The file could not be read. Upload an Excel (.xlsx, .xls) or CSV file.", 400);
  }
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new MigrationError("The file has no sheets.", 400);

  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, blankrows: true, raw: true });
  // Header = first row with any text
  const headerIndex = grid.findIndex((r) => Array.isArray(r) && r.some((c) => c !== null && String(c).trim() !== ""));
  if (headerIndex < 0) throw new MigrationError("The file is empty.", 400);

  const headers = (grid[headerIndex] as unknown[]).map((h) => (h === null ? "" : String(h).trim()));
  const rows: MigrationRow[] = [];

  for (let i = headerIndex + 1; i < grid.length; i++) {
    const cells = (grid[i] ?? []) as unknown[];
    if (!cells.some((c) => c !== null && String(c).trim() !== "")) continue;
    const row: MigrationRow = { __row: i + 1 };
    headers.forEach((h, c) => {
      if (!h) return;
      const v = cells[c];
      row[h] = v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}` : (v as MigrationRow[string]) ?? null;
    });
    rows.push(row);
    if (rows.length > MAX_IMPORT_ROWS) throw new MigrationError(`A file can hold up to ${MAX_IMPORT_ROWS} lines. Split it into smaller files.`, 413);
  }

  if (!rows.length) throw new MigrationError("The file has a header row but no lines.", 400);
  return { rows, headers: headers.filter(Boolean) };
}
