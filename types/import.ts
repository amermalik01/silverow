// types/import.ts
// Excel imports: what a template asks for, and what an import run reports back.

/** How a column's cells are checked before anything is imported. */
export type ImportColumnKind = "text" | "number" | "date" | "email" | "yesno";

export interface ImportColumn {
  /** Header written in the template. Cells are matched on it, ignoring case and spaces. */
  label: string;
  required?: boolean;
  kind?: ImportColumnKind;
  /** Shown in the template's help sheet, e.g. "ACME LTD". */
  example?: string;
  /** One short line for someone who has never seen the system, e.g. "Must match a Unit of Measure code". */
  hint?: string;
}

export interface ImportTemplate {
  /** Download name without the extension, e.g. "Customer contacts". */
  fileName: string;
  columns: ImportColumn[];
}

/** One spreadsheet row, keyed by the template's column label. Row 2 is the first row under the headers. */
export interface ImportRow {
  rowNumber: number;
  values: Record<string, string>;
}

export interface ImportRowProblem {
  rowNumber: number;
  message: string;
}

export interface ImportOutcome {
  imported: number;
  failed: ImportRowProblem[];
}

/** Called while rows are being imported; `done` counts rows finished so far. */
export type ImportProgress = (done: number) => void;

export type ImportRunner = (
  rows: ImportRow[],
  progress: ImportProgress,
) => Promise<ImportOutcome>;

/* ---------------------------------------------------------------- data migration page */

export interface MigrationTarget {
  key: string;
  label: string;
  /** What it brings in, in plain words. */
  description: string;
  template: ImportTemplate;
}

export interface MigrationSection {
  title: string;
  targets: MigrationTarget[];
}

export interface MigrationGroup {
  key: string;
  title: string;
  icon: string;
  /** Permission module, e.g. "dm_customer" → dm_customer.view / .create. */
  permissionModule: string;
  /** One plain-words hint, e.g. "Contacts are matched to a customer by its Customer Code." */
  tip?: string;
  sections: MigrationSection[];
}

/** One tab of the page: related groups shown together. */
export interface MigrationCategory {
  key: string;
  title: string;
  icon: string;
  description: string;
  /** MigrationGroup keys, in the order they are shown. */
  groups: string[];
}
