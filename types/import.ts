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
  /** Longest text the cell may hold. Defaults to MAX_CELL_LENGTH. */
  maxLength?: number;
  /** The only values allowed. The template gives the column a dropdown of them. */
  options?: readonly string[];
  /** A dropdown filled from the company's own setup when the template is downloaded. */
  list?: ImportListKey;
}

/** Setup lists a template column can offer as a dropdown. */
export type ImportListKey =
  | "sources"
  | "currencies"
  | "vat_business_groups"
  | "employees"
  | "sales_payment_terms"
  | "sales_payment_methods"
  | "sales_posting_groups"
  | "uoms"
  | "item_categories"
  | "item_brands"
  | "vat_product_groups"
  | "purchase_payment_terms"
  | "purchase_payment_methods"
  | "purchase_posting_groups"
  | "bank_accounts"
  | "gl_posting_accounts";

/** The values of each setup list, as the import API sends them for the template. */
export type ImportLists = Partial<Record<ImportListKey, string[]>>;

/** One sheet (tab) of a template. */
export interface ImportSheet {
  /** Tab name, e.g. "Contacts". Matched ignoring case and spaces. */
  name: string;
  columns: ImportColumn[];
  /** A file without this tab can't be imported. Other tabs may be left out or left empty. */
  required?: boolean;
}

/** Longest text any cell may hold when its column sets no limit of its own. */
export const MAX_CELL_LENGTH = 5000;

export interface ImportTemplate {
  /** Name of what it imports, e.g. "Customer Contacts". Downloads as "Customer Contacts Import Template.xlsx". */
  fileName: string;
  /** Tabs to fill in, in the order they are imported. Most templates have one. */
  sheets: ImportSheet[];
  /** Extra lines for the template's help sheet, e.g. how its tabs link up. */
  tips?: string[];
}

/** One spreadsheet row, keyed by the template's column label. `rowNumber` is its row in Excel (3 is the first under the headers). */
export interface ImportRow {
  /** The template sheet it came from. */
  sheet: string;
  rowNumber: number;
  values: Record<string, string>;
}

export interface ImportRowProblem {
  sheet: string;
  rowNumber: number;
  message: string;
}

/** Called while rows are being imported; `done` counts rows finished so far. */
export type ImportProgress = (done: number) => void;

/**
 * How an import ended. Imports are all-or-nothing: unless every row is saved,
 * nothing is saved.
 */
export type ImportResult =
  | { status: "imported"; imported: number }
  /** Some rows couldn't be saved, so nothing was saved. */
  | { status: "rejected"; problems: ImportRowProblem[] }
  /** The person cancelled, so nothing was saved. */
  | { status: "cancelled" };

/**
 * Saves the rows. `signal` aborts when the person cancels; the runner must then undo
 * everything and resolve with { status: "cancelled" }. Throw only for unexpected failures.
 * `saving` is called once every row is in and the import is being made final –
 * from then on it can no longer be cancelled.
 */
export type ImportRunner = (
  rows: ImportRow[],
  events: { progress: ImportProgress; saving: () => void; signal: AbortSignal },
) => Promise<ImportResult>;

/* ---------------------------------------------------------------- data migration page */

export interface MigrationTarget {
  key: string;
  label: string;
  /** What it brings in, in plain words. */
  description: string;
  template: ImportTemplate;
  /** True while this one tile can't import yet, even though the rest of its group can. */
  comingSoon?: boolean;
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
  /** API that saves this group's rows. Without it the import isn't switched on yet. */
  importUrl?: string;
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

/** One line of an import API's streamed reply (newline-delimited JSON). */
export type ImportStreamMessage =
  | { type: "progress"; done: number }
  | { type: "saving" }
  | { type: "result"; result: ImportResult }
  | { type: "error"; message: string };
