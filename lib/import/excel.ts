// lib/import/excel.ts
// Excel help for imports: make the template, read a filled-in file, and check every row
// in plain words before anything is sent anywhere. A template can have several tabs
// (e.g. General, Contacts, Locations, Notes); most have one.

import * as XLSX from "xlsx";

import { normalise, sheetOf } from "@/lib/import/check";
import {
  MAX_CELL_LENGTH,
  type ImportColumn,
  type ImportLists,
  type ImportRow,
  type ImportRowProblem,
  type ImportSheet,
  type ImportTemplate,
} from "@/types/import";

export { checkRows } from "@/lib/import/check";

export const ACCEPTED_FILES = ".xlsx,.xls,.csv";
const ACCEPTED_EXT = /\.(xlsx|xls|csv)$/i;

const HELP_SHEET = "How to fill it in";
const LISTS_SHEET = "Lists";
const FIX_COLUMN = "What to fix";
/** Dropdowns cover this many rows under the headers: as many as one import takes. */
const DROPDOWN_ROWS = 5000;

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** True when the template has more than one tab, so rows and problems name their tab. */
export const hasTabs = (template: ImportTemplate) => template.sheets.length > 1;

/* -------------------------------------------------------------------- template */

/** The values a column's dropdown offers, or null when it has none. */
function dropdownOf(column: ImportColumn, lists: ImportLists): readonly string[] | null {
  if (column.options?.length) return column.options;
  if (column.kind === "yesno") return ["Yes", "No"];
  if (column.list) {
    const values = lists[column.list];
    return values?.length ? values : null;
  }
  return null;
}

/**
 * The template as an .xlsx file: a tab per sheet with its headers, a tab explaining each column,
 * and dropdowns on every column with set values (`lists` fills the ones taken from Setup).
 * `rows` can put rows under a tab's headers (tab name → cells in column order), e.g. for sample files.
 */
export function buildTemplateFile(template: ImportTemplate, lists: ImportLists = {}, rows: Record<string, string[][]> = {}): Uint8Array {
  const book = XLSX.utils.book_new();
  const tabs = hasTabs(template);

  // Every dropdown's values go in one column of a hidden Lists tab, so long lists work too.
  const listColumns: string[][] = [];
  const listRefs = new Map<string, string>();
  const refFor = (values: readonly string[]) => {
    const key = values.join("\u0000");
    if (!listRefs.has(key)) {
      const letter = XLSX.utils.encode_col(listColumns.length);
      listColumns.push([...values]);
      listRefs.set(key, `${LISTS_SHEET}!$${letter}$2:$${letter}$${values.length + 1}`);
    }
    return listRefs.get(key) as string;
  };

  const validations: { sheetIndex: number; items: { sqref: string; formula: string; label: string }[] }[] = [];

  template.sheets.forEach((sheet, sheetIndex) => {
    const data = XLSX.utils.aoa_to_sheet([sheet.columns.map((c) => c.label), ...(rows[sheet.name] ?? [])]);
    data["!cols"] = sheet.columns.map((c) => ({ wch: Math.max(14, c.label.length + 4, (c.example ?? "").length + 2) }));
    XLSX.utils.book_append_sheet(book, data, sheet.name);

    const items = sheet.columns.flatMap((c, i) => {
      const values = dropdownOf(c, lists);
      if (!values) return [];
      const letter = XLSX.utils.encode_col(i);
      return [{ sqref: `${letter}2:${letter}${DROPDOWN_ROWS + 1}`, formula: refFor(values), label: c.label }];
    });
    validations.push({ sheetIndex, items });
  });

  const helpRows: string[][] = [
    tabs ? ["Tab", "Column", "Must fill in?", "Example", "What to put"] : ["Column", "Must fill in?", "Example", "What to put"],
    ...template.sheets.flatMap((sheet) =>
      sheet.columns.map((c) => {
        const row = [c.label, c.required ? "Yes" : "No", c.example ?? "", helpText(c)];
        return tabs ? [sheet.name, ...row] : row;
      }),
    ),
    [],
    ["Tips"],
    ...(template.tips ?? []).map((t) => [t]),
    [tabs ? "Fill in one row per record on each tab, starting on row 2. Leave a tab empty if you have nothing for it." : "Fill in the first sheet only, one row per record, starting on row 2."],
    ["Don't change or move the headers in row 1, or rename the tabs."],
    ["Columns with a small arrow have a dropdown: pick from it."],
    ["Dates: write them as year-month-day, e.g. 2026-03-14, or as 14/03/2026."],
  ];
  const help = XLSX.utils.aoa_to_sheet(helpRows);
  help["!cols"] = tabs ? [{ wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 26 }, { wch: 80 }] : [{ wch: 28 }, { wch: 14 }, { wch: 26 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(book, help, HELP_SHEET);

  if (listColumns.length) {
    const longest = Math.max(...listColumns.map((l) => l.length));
    const grid: string[][] = [listColumns.map((_, i) => `List ${i + 1}`)];
    for (let r = 0; r < longest; r++) grid.push(listColumns.map((l) => l[r] ?? ""));
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(grid), LISTS_SHEET);
  }
  book.Workbook = { Sheets: book.SheetNames.map((name) => ({ Hidden: name === LISTS_SHEET ? 1 : 0 })) };

  // SheetJS can't write dropdowns or frozen headers, so they are added to each tab's XML.
  const zip = XLSX.CFB.read(new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer), { type: "array" });
  validations.forEach(({ sheetIndex, items }) => {
    const entry = XLSX.CFB.find(zip, `/xl/worksheets/sheet${sheetIndex + 1}.xml`);
    if (!entry) return;
    let xml = new TextDecoder().decode(entry.content as Uint8Array);
    xml = freezeHeader(xml);
    if (items.length) xml = addDropdowns(xml, items);
    const content = new TextEncoder().encode(xml);
    entry.content = content;
    entry.size = content.length;
  });
  return new Uint8Array(XLSX.CFB.write(zip, { fileType: "zip", type: "array" }) as ArrayBuffer);
}

/** Downloads the template as "<name> Import Template.xlsx". */
export function downloadTemplate(template: ImportTemplate, lists: ImportLists = {}): void {
  saveFile(buildTemplateFile(template, lists), `${template.fileName} Import Template.xlsx`);
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Keeps row 1 in view while scrolling. */
function freezeHeader(xml: string): string {
  return xml.replace(
    /<sheetView([^>]*?)\/>/,
    '<sheetView$1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>',
  );
}

/** Adds list dropdowns where the file format expects them: after the cells, before page settings. */
function addDropdowns(xml: string, items: { sqref: string; formula: string; label: string }[]): string {
  const block =
    `<dataValidations count="${items.length}">` +
    items
      .map(
        (v) =>
          `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" ` +
          `errorTitle="${escapeXml(v.label.slice(0, 32))}" error="Pick a value from the list." sqref="${v.sqref}">` +
          `<formula1>${escapeXml(v.formula)}</formula1></dataValidation>`,
      )
      .join("") +
    `</dataValidations>`;
  const after = /<(hyperlinks|printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks|ignoredErrors|drawing|legacyDrawing|tableParts|extLst)[\s>/]/.exec(xml);
  const at = after ? after.index : xml.lastIndexOf("</worksheet>");
  return `${xml.slice(0, at)}${block}${xml.slice(at)}`;
}

function saveFile(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_TYPE }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function helpText(column: ImportColumn): string {
  const kind =
    column.options ? `Pick one: ${column.options.join(", ")}.`
    : column.list ? "Pick from the dropdown: it lists what is in your Setup."
    : column.kind === "number" ? "A number, no currency sign."
    : column.kind === "date" ? "A date."
    : column.kind === "email" ? "An email address."
    : column.kind === "yesno" ? "Yes or No."
    : "";
  const max = column.maxLength ?? MAX_CELL_LENGTH;
  const length = max < MAX_CELL_LENGTH ? `${max} characters at most.` : "";
  return [column.hint, kind, length].filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------- read a file */

/** A column in the file that won't be imported: not in the template, or with no header at all. */
export interface IgnoredColumn {
  /** The tab it is on. */
  sheet: string;
  /** Spreadsheet letter, e.g. "H". */
  letter: string;
  /** Its header, or null when the header cell is empty. */
  header: string | null;
  /** Rows that have something in this column. */
  rows: number[];
}

export type ReadResult =
  | {
      ok: true;
      rows: ImportRow[];
      /** e.g. "Previous Code", or "Contacts › Previous Code" when the template has tabs. */
      missingColumns: string[];
      ignoredColumns: IgnoredColumn[];
      /** Tabs in the file that aren't in the template and have something in them. */
      ignoredSheets: string[];
    }
  | { ok: false; message: string };

/** Reads each of the template's tabs from the file and lines its columns up with the template. */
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
  if (!book.SheetNames.length) return { ok: false, message: "The file has no sheets in it." };

  const tabs = hasTabs(template);
  const byName = new Map(book.SheetNames.map((n) => [normalise(n), n]));
  const rows: ImportRow[] = [];
  const missingColumns: string[] = [];
  const ignoredColumns: IgnoredColumn[] = [];
  const used = new Set<string>();

  for (const sheet of template.sheets) {
    // A one-tab template reads its tab by name, or else the file's first sheet (e.g. a CSV).
    const fileSheet = byName.get(normalise(sheet.name)) ?? (tabs ? undefined : book.SheetNames[0]);
    if (!fileSheet) {
      if (sheet.required) {
        return { ok: false, message: `This file has no "${sheet.name}" tab. Download the template and fill in its tabs.` };
      }
      continue;
    }
    used.add(fileSheet);
    const read = readSheet(book.Sheets[fileSheet], sheet);
    if (!read) continue;
    rows.push(...read.rows);
    ignoredColumns.push(...read.ignoredColumns);
    // A tab with nothing under its headers is fine even if a header is missing.
    if (read.rows.length || sheet.required) missingColumns.push(...read.missing.map((m) => (tabs ? `${sheet.name} › ${m}` : m)));
  }

  const ignoredSheets = tabs
    ? book.SheetNames.filter((n) => {
        if (used.has(n) || [HELP_SHEET, LISTS_SHEET].some((h) => normalise(h) === normalise(n))) return false;
        const grid = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[n], { header: 1, defval: "" });
        return grid.some((r) => r.some((c) => String(c).trim() !== ""));
      })
    : [];

  return { ok: true, rows, missingColumns, ignoredColumns, ignoredSheets };
}

/** One tab: its rows, required columns it lacks, and columns that won't be read. Null when the tab is empty. */
function readSheet(
  fileSheet: XLSX.WorkSheet | undefined,
  sheet: ImportSheet,
): { rows: ImportRow[]; missing: string[]; ignoredColumns: IgnoredColumn[] } | null {
  if (!fileSheet) return null;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(fileSheet, { header: 1, raw: false, dateNF: "yyyy-mm-dd", defval: "" });
  const headerIndex = grid.findIndex((r) => r.some((cell) => String(cell).trim() !== ""));
  if (headerIndex < 0) return null;

  const headers = grid[headerIndex].map((h) => String(h).trim());
  const position = new Map<string, number>();
  headers.forEach((h, i) => {
    if (h && !position.has(normalise(h))) position.set(normalise(h), i);
  });

  const used = new Set(sheet.columns.map((c) => position.get(normalise(c.label))).filter((i): i is number => i !== undefined));
  const missing = sheet.columns.filter((c) => c.required && !position.has(normalise(c.label))).map((c) => c.label);

  // Every column we won't read, with the rows that have something in it, so the person knows what is left behind.
  const ignored = new Map<number, IgnoredColumn>();
  const ignore = (index: number) => {
    if (!ignored.has(index)) {
      const header = headers[index] ?? "";
      ignored.set(index, { sheet: sheet.name, letter: XLSX.utils.encode_col(index), header: header || null, rows: [] });
    }
    return ignored.get(index) as IgnoredColumn;
  };
  const isFixColumn = (h: string) => normalise(h) === normalise(FIX_COLUMN);
  headers.forEach((h, i) => {
    if (h && !used.has(i) && !isFixColumn(h)) ignore(i);
  });

  const rows: ImportRow[] = [];
  grid.slice(headerIndex + 1).forEach((cells, i) => {
    const values: Record<string, string> = {};
    let empty = true;

    sheet.columns.forEach((c) => {
      const at = position.get(normalise(c.label));
      const value = at === undefined ? "" : String(cells[at] ?? "").trim();
      if (value) empty = false;
      values[c.label] = value;
    });

    const rowNumber = headerIndex + i + 2;
    cells.forEach((cell, at) => {
      if (used.has(at) || String(cell ?? "").trim() === "") return;
      if (isFixColumn(headers[at] ?? "")) return;
      ignore(at).rows.push(rowNumber);
      empty = false;
    });

    if (!empty) rows.push({ sheet: sheet.name, rowNumber, values });
  });

  const ignoredColumns = [...ignored.entries()].sort(([a], [b]) => a - b).map(([, c]) => c);
  return { rows, missing, ignoredColumns };
}

/* ---------------------------------------------------------- download the problems */

/** "Row 4", or "Contacts row 4" when the template has tabs. */
export function rowName(template: ImportTemplate, row: { sheet: string; rowNumber: number }): string {
  return hasTabs(template) ? `${row.sheet} row ${row.rowNumber}` : `Row ${row.rowNumber}`;
}

/** Key that tells rows apart across tabs. */
export const rowKey = (row: { sheet: string; rowNumber: number }) => `${normalise(row.sheet)}#${row.rowNumber}`;

/**
 * The whole file back, with a "What to fix" column filled in on the rows that need it,
 * ready to correct and import again. (Imports are all-or-nothing, so the whole file goes in again.)
 */
export function downloadRowsToFix(template: ImportTemplate, rows: ImportRow[], problems: ImportRowProblem[]): void {
  const byRow = new Map<string, string>();
  problems.forEach((p) => {
    const key = rowKey(p);
    byRow.set(key, byRow.has(key) ? `${byRow.get(key)}; ${p.message}` : p.message);
  });

  const book = XLSX.utils.book_new();
  template.sheets.forEach((sheet) => {
    const sheetRows = rows.filter((r) => sheetOf(template, r.sheet) === sheet);
    if (hasTabs(template) && !sheetRows.length) return;
    const labels = sheet.columns.map((c) => c.label);
    const data = XLSX.utils.aoa_to_sheet([
      [...labels, FIX_COLUMN],
      ...sheetRows.map((r) => [...labels.map((l) => r.values[l] ?? ""), byRow.get(rowKey(r)) ?? ""]),
    ]);
    data["!cols"] = [...labels.map((l) => ({ wch: Math.max(14, l.length + 4) })), { wch: 60 }];
    XLSX.utils.book_append_sheet(book, data, sheet.name);
  });
  saveFile(new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer), `${template.fileName} Import - what to fix.xlsx`);
}
