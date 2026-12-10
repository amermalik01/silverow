// lib/import/excel.ts
// Browser-side Excel help for imports: make the template, read a filled-in file,
// and check every row in plain words before anything is sent anywhere.

import * as XLSX from "xlsx";

import type { ImportColumn, ImportRow, ImportRowProblem, ImportTemplate } from "@/types/import";

export const ACCEPTED_FILES = ".xlsx,.xls,.csv";
const ACCEPTED_EXT = /\.(xlsx|xls|csv)$/i;

const DATA_SHEET = "Fill in here";
const HELP_SHEET = "How to fill it in";

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9%]/g, "");

/* -------------------------------------------------------------------- template */

/** Downloads the template: one sheet with the headers to fill in, one explaining each column. */
export function downloadTemplate(template: ImportTemplate): void {
  const book = XLSX.utils.book_new();

  const data = XLSX.utils.aoa_to_sheet([template.columns.map((c) => c.label)]);
  data["!cols"] = template.columns.map((c) => ({ wch: Math.max(14, c.label.length + 4, (c.example ?? "").length + 2) }));
  XLSX.utils.book_append_sheet(book, data, DATA_SHEET);

  const help = XLSX.utils.aoa_to_sheet([
    ["Column", "Must fill in?", "Example", "What to put"],
    ...template.columns.map((c) => [c.label, c.required ? "Yes" : "No", c.example ?? "", helpText(c)]),
    [],
    ["Tips"],
    ["Fill in the first sheet only, one row per record, starting on row 2."],
    ["Don't change or move the headers in row 1."],
    ["Dates: write them as year-month-day, e.g. 2026-03-14, or as 14/03/2026."],
    ["Yes/No columns: write Yes or No."],
  ]);
  help["!cols"] = [{ wch: 28 }, { wch: 14 }, { wch: 26 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(book, help, HELP_SHEET);

  XLSX.writeFile(book, `${template.fileName} - template.xlsx`);
}

function helpText(column: ImportColumn): string {
  const kind =
    column.kind === "number" ? "A number, no currency sign."
    : column.kind === "date" ? "A date."
    : column.kind === "email" ? "An email address."
    : column.kind === "yesno" ? "Yes or No."
    : "";
  return [column.hint, kind].filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------- read a file */

export type ReadResult =
  | { ok: true; rows: ImportRow[]; missingColumns: string[]; extraColumns: string[] }
  | { ok: false; message: string };

/** Reads the first sheet (or the "Fill in here" sheet) and lines its columns up with the template. */
export async function readImportFile(file: File, template: ImportTemplate): Promise<ReadResult> {
  if (!ACCEPTED_EXT.test(file.name)) {
    return { ok: false, message: "That isn't an Excel file. Please choose the template you downloaded (.xlsx)." };
  }

  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  } catch {
    return { ok: false, message: "We couldn't open that file. Save it again in Excel and try once more." };
  }

  const sheetName = book.SheetNames.includes(DATA_SHEET) ? DATA_SHEET : book.SheetNames[0];
  const sheet = sheetName ? book.Sheets[sheetName] : undefined;
  if (!sheet) return { ok: false, message: "The file has no sheets in it." };

  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, dateNF: "yyyy-mm-dd", defval: "" });
  const headerIndex = grid.findIndex((r) => r.some((cell) => String(cell).trim() !== ""));
  if (headerIndex < 0) return { ok: false, message: "The file is empty. Fill in the template and choose it again." };

  const headers = grid[headerIndex].map((h) => String(h).trim());
  const position = new Map<string, number>();
  headers.forEach((h, i) => {
    if (h && !position.has(normalise(h))) position.set(normalise(h), i);
  });

  const known = new Set(template.columns.map((c) => normalise(c.label)));
  const missingColumns = template.columns.filter((c) => c.required && !position.has(normalise(c.label))).map((c) => c.label);
  const extraColumns = headers.filter((h) => h && !known.has(normalise(h)) && normalise(h) !== "whattofix");

  const rows: ImportRow[] = [];
  grid.slice(headerIndex + 1).forEach((cells, i) => {
    const values: Record<string, string> = {};
    let empty = true;

    template.columns.forEach((c) => {
      const at = position.get(normalise(c.label));
      const value = at === undefined ? "" : String(cells[at] ?? "").trim();
      if (value) empty = false;
      values[c.label] = value;
    });

    if (!empty) rows.push({ rowNumber: headerIndex + i + 2, values });
  });

  return { ok: true, rows, missingColumns, extraColumns };
}

/* ------------------------------------------------------------------ check rows */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const YES_NO = new Set(["yes", "no", "y", "n", "true", "false", "1", "0"]);

function isDate(value: string): boolean {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const uk = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : uk ? [uk[3], uk[2], uk[1]] : [];
  if (!y) return false;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return date.getMonth() === Number(m) - 1 && date.getDate() === Number(d);
}

function cellProblem(column: ImportColumn, value: string): string | null {
  if (!value) return column.required ? `${column.label} is empty` : null;

  switch (column.kind) {
    case "number":
      return Number.isFinite(Number(value.replace(/[,£$€\s]/g, ""))) ? null : `${column.label} "${value}" isn't a number`;
    case "date":
      return isDate(value) ? null : `${column.label} "${value}" isn't a date (use 2026-03-14)`;
    case "email":
      return EMAIL.test(value) ? null : `${column.label} "${value}" isn't an email address`;
    case "yesno":
      return YES_NO.has(value.toLowerCase()) ? null : `${column.label} should be Yes or No`;
    default:
      return null;
  }
}

/** Every problem in a row, joined into one readable line. Empty array = the row is fine. */
export function checkRows(rows: ImportRow[], template: ImportTemplate): ImportRowProblem[] {
  const problems: ImportRowProblem[] = [];

  rows.forEach((row) => {
    const found = template.columns
      .map((c) => cellProblem(c, row.values[c.label] ?? ""))
      .filter((p): p is string => p !== null);
    if (found.length) problems.push({ rowNumber: row.rowNumber, message: found.join("; ") });
  });

  return problems;
}

/* ---------------------------------------------------------- download the problems */

/** The rows that need fixing, with a "What to fix" column, ready to correct and import again. */
export function downloadProblemRows(template: ImportTemplate, rows: ImportRow[], problems: ImportRowProblem[]): void {
  const byRow = new Map(problems.map((p) => [p.rowNumber, p.message]));
  const labels = template.columns.map((c) => c.label);

  const sheet = XLSX.utils.aoa_to_sheet([
    [...labels, "What to fix"],
    ...rows.filter((r) => byRow.has(r.rowNumber)).map((r) => [...labels.map((l) => r.values[l] ?? ""), byRow.get(r.rowNumber) ?? ""]),
  ]);
  sheet["!cols"] = [...labels.map((l) => ({ wch: Math.max(14, l.length + 4) })), { wch: 60 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, DATA_SHEET);
  XLSX.writeFile(book, `${template.fileName} - rows to fix.xlsx`);
}
