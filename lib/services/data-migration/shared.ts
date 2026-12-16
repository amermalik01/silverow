// lib/services/data-migration/shared.ts
// What every Data Migration import shares: the all-or-nothing transaction, cancelling,
// reading cells into real values, plain-words problems and setup lookups.
//
// All-or-nothing: the whole file is saved in one transaction. Every row is still tried
// (a savepoint per row) so that every problem row can be reported, not just the first –
// then, if anything failed or the person cancelled, everything is rolled back.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { MIGRATION_GROUPS } from "@/lib/data-migration/catalog";
import { checkRows } from "@/lib/import/check";
import { EMAIL_PATTERN, isoDate, number, text, yesNo } from "@/lib/import/values";
import type { ImportListKey, ImportLists, ImportResult, ImportRow, ImportRowProblem, ImportTemplate } from "@/types/import";

export type Values = Record<string, string>;

export interface ImportUser {
  companyId: string;
  userId: string;
  userName: string;
}

/** How the route keeps the import in touch with the person watching it. */
export interface ImportRunEvents {
  progress: (done: number) => void;
  /** Every row went in; the import is being made final and can no longer be cancelled. */
  saving: () => void;
  /** True once the person has cancelled (or closed the connection). */
  isCancelled: () => boolean;
}

/** A problem with the row itself, worded for the person who filled in the sheet. */
export class RowError extends Error {}

/* ------------------------------------------------------------------ reading cells */

export function required(values: Values, label: string): string {
  const value = text(values[label]);
  if (!value) throw new RowError(`${label} is empty`);
  return value;
}

/** Matches a cell to one of the allowed words, ignoring upper/lower case. */
export function oneOf<T extends string>(value: string | null, allowed: readonly T[], label: string): T | null {
  if (!value) return null;
  const match = allowed.find((a) => a.toLowerCase() === value.toLowerCase());
  if (!match) throw new RowError(`${label} "${value}" should be one of: ${allowed.join(", ")}`);
  return match;
}

export function email(values: Values, label: string): string | null {
  const value = text(values[label]);
  if (value && !EMAIL_PATTERN.test(value)) throw new RowError(`${label} "${value}" isn't an email address`);
  return value;
}

export function date(values: Values, label: string): string | null {
  const value = isoDate(values[label]);
  if (value === undefined) throw new RowError(`${label} "${values[label]}" isn't a date (use 2026-03-14)`);
  return value;
}

/** A number that can't be below 0, or null when the cell is empty. */
export function amount(values: Values, label: string): number | null {
  const value = number(values[label]);
  if (Number.isNaN(value)) throw new RowError(`${label} "${values[label]}" isn't a number`);
  if (value !== null && value < 0) throw new RowError(`${label} can't be below 0`);
  return value;
}

/** Yes/No cell, or null when empty so an existing value is kept. */
export function optionalYesNo(values: Values, label: string): boolean | null {
  return text(values[label]) ? yesNo(values[label]) : null;
}

/** Websites written without https:// are saved with it. */
export function website(values: Values, label: string): string | null {
  const value = text(values[label]);
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/* ------------------------------------------------------------------ setup lookups */

/**
 * The setup values an import accepts, as `key` (what goes in the spreadsheet) and `id`.
 * Imports match against these, and template dropdowns are filled from them, so the two always agree.
 */
const SETUP_LIST_SQL: Record<ImportListKey, string> = {
  sources: `SELECT id, name AS key FROM crm_sources WHERE company_id = $1`,
  currencies: `SELECT c.id, c.code AS key
                 FROM currencies c
                 JOIN company_currencies cc ON cc.currency_id = c.id AND cc.company_id = $1 AND cc.status = 1
                WHERE c.status = 1`,
  vat_business_groups: `SELECT id, name AS key FROM vat_business_posting_groups WHERE company_id = $1 AND is_active = TRUE`,
  employees: `SELECT id, TRIM(CONCAT_WS(' ', first_name, last_name)) AS key
                FROM employees WHERE company_id = $1 AND COALESCE(LOWER(status), 'active') = 'active'`,
  sales_payment_terms: `SELECT id, name AS key FROM payment_terms
                          WHERE company_id = $1 AND module_type = 'sales' AND COALESCE(is_active, TRUE)`,
  sales_payment_methods: `SELECT id, name AS key FROM payment_method
                            WHERE company_id = $1 AND module_type = 'sales' AND COALESCE(is_active, TRUE)`,
  sales_posting_groups: `SELECT id, name AS key FROM sales_posting_groups WHERE company_id = $1`,
  uoms: `SELECT id, name AS key FROM uoms WHERE company_id = $1 AND COALESCE(status::text, '1') = '1'`,
  item_categories: `SELECT id, name AS key FROM item_categories WHERE company_id = $1 AND COALESCE(status::text, '1') = '1'`,
  item_brands: `SELECT id, name AS key FROM item_brands WHERE company_id = $1 AND COALESCE(status::text, '1') = '1'`,
  vat_product_groups: `SELECT id, name AS key FROM vat_product_posting_groups WHERE company_id = $1 AND is_active = TRUE`,
  purchase_payment_terms: `SELECT id, name AS key FROM payment_terms
                             WHERE company_id = $1 AND module_type = 'purchases' AND COALESCE(is_active, TRUE)`,
  purchase_payment_methods: `SELECT id, name AS key FROM payment_method
                               WHERE company_id = $1 AND module_type = 'purchases' AND COALESCE(is_active, TRUE)`,
  purchase_posting_groups: `SELECT id, name AS key FROM purchase_posting_groups WHERE company_id = $1`,
  bank_accounts: `SELECT id, TRIM(account_name) AS key FROM bank_accounts WHERE company_id = $1`,
  // Shown as "2510 - Trade Payables"; the import also accepts just the code or the name.
  gl_posting_accounts: `SELECT id, code || ' - ' || name AS key FROM chart_of_accounts
                          WHERE company_id = $1 AND COALESCE(is_active, TRUE) AND gl_account_type = 'Posting'`,
};

/** Values for template dropdowns, sorted, without blanks or repeats. */
export async function loadImportLists(companyId: string, keys: readonly ImportListKey[]): Promise<ImportLists> {
  const lists: ImportLists = {};
  for (const key of keys) {
    const { rows } = await pool.query<{ key: string | null }>(SETUP_LIST_SQL[key], [companyId]);
    const values = rows.map((r) => (r.key ?? "").trim()).filter(Boolean);
    lists[key] = [...new Set(values)].sort((a, b) => a.localeCompare(b));
  }
  return lists;
}

/** Setup lists (currencies, VAT groups, …) loaded once per import and matched by name or code. */
export class SetupLookups {
  private cache = new Map<string, Map<string, string>>();

  constructor(
    protected client: PoolClient,
    protected companyId: string,
  ) {}

  /** Loads `sql` (returning id + key) once, then finds `value` in it ignoring case. */
  protected async find(list: string, sql: string, params: unknown[], value: string, notFound: string): Promise<string> {
    let entries = this.cache.get(list);
    if (!entries) {
      const { rows } = await this.client.query<{ id: string; key: string | null }>(sql, params);
      // Setup rows without a name or code can't be typed in a spreadsheet, so they are skipped.
      entries = new Map(rows.filter((r) => r.key?.trim()).map((r) => [(r.key ?? "").trim().toLowerCase(), r.id]));
      this.cache.set(list, entries);
    }
    const id = entries.get(value.trim().toLowerCase());
    if (!id) throw new RowError(notFound);
    return id;
  }

  currency(code: string): Promise<string> {
    return this.find(
      "currency",
      SETUP_LIST_SQL.currencies,
      [this.companyId],
      code,
      `Currency "${code}" isn't one of your currencies. Use a code like GBP, or leave it empty.`,
    );
  }

  source(name: string): Promise<string> {
    return this.find(
      "source",
      SETUP_LIST_SQL.sources,
      [this.companyId],
      name,
      `Source "${name}" isn't set up. Add it in Setup › Sales › Sources, or leave it empty.`,
    );
  }

  vatGroup(name: string): Promise<string> {
    return this.find(
      "vat",
      SETUP_LIST_SQL.vat_business_groups,
      [this.companyId],
      name,
      `VAT Business Group "${name}" isn't set up. Check the name, or leave it empty.`,
    );
  }
}

/* ------------------------------------------------------------------ number series */

/**
 * Imported codes like CU0042 would clash with the next numbers the system hands out,
 * so move the module's number series past the highest imported one.
 */
/**
 * Moves a number series past the highest imported code, so codes made later don't clash.
 * `otherPrefixes` are prefixes the screens also number with, when they differ from the series' own
 * (SRM codes look like SRM0001 while the series prefix is SR).
 */
export async function moveNumberSeriesPast(
  client: PoolClient,
  companyId: string,
  module: string,
  codes: string[],
  otherPrefixes: string[] = [],
) {
  if (!codes.length) return;
  const { rows } = await client.query<{ id: string; prefix: string | null; suffix: string | null; current_value: number }>(
    `SELECT id, prefix, suffix, current_value FROM sequences WHERE company_id = $1 AND module = $2 FOR UPDATE`,
    [companyId, module],
  );
  const series = rows[0];
  if (!series) return;
  const prefixes = [series.prefix ?? "", ...otherPrefixes].map((p) => p.toUpperCase());
  const suffix = (series.suffix ?? "").toUpperCase();
  let highest = series.current_value;
  for (const raw of codes) {
    const code = raw.toUpperCase();
    if (!code.endsWith(suffix)) continue;
    for (const prefix of prefixes) {
      if (!code.startsWith(prefix)) continue;
      const middle = code.slice(prefix.length, code.length - suffix.length);
      if (/^\d+$/.test(middle)) highest = Math.max(highest, Number(middle));
    }
  }
  if (highest > series.current_value) {
    await client.query(`UPDATE sequences SET current_value = $2 WHERE id = $1`, [series.id, highest]);
  }
}

/* ------------------------------------------------------------------ running an import */

/** Turns a database error into words someone filling in a spreadsheet can act on. */
function explain(error: unknown): string {
  if (error instanceof RowError) return error.message;
  const code = (error as { code?: string }).code;
  if (code === "22001") return "One of the cells is too long for where it is saved";
  if (code === "23505") return "This would make a duplicate (for example a second main contact or address)";
  if (code === "23514") return "One of the values isn't allowed here";
  console.error("Data migration row failed:", error);
  return "This row couldn't be saved. Check its values and try again.";
}

function findTemplate(targetKey: string): ImportTemplate | undefined {
  for (const group of MIGRATION_GROUPS) {
    for (const section of group.sections) {
      const found = section.targets.find((t) => t.key === targetKey);
      if (found) return found.template;
    }
  }
  return undefined;
}

/** What one import does with its rows, set up once the transaction has started. */
export interface RowSaver {
  save: (row: ImportRow) => Promise<void>;
  /** Called after a row is rolled back, to forget anything remembered about it. */
  rowFailed?: (row: ImportRow) => void;
  /** Called once every row is in, just before the transaction is committed. */
  finish?: () => Promise<void>;
}

/**
 * Runs one file through `prepare`'s saver in a single transaction.
 * Every row goes in, or none do.
 */
export async function runAllOrNothing(
  target: string,
  rows: ImportRow[],
  events: ImportRunEvents,
  prepare: (client: PoolClient) => RowSaver,
): Promise<ImportResult> {
  // Same checks the page ran, in case the file was changed or the page skipped them.
  const template = findTemplate(target);
  const cellProblems = template ? checkRows(rows, template) : [];
  if (cellProblems.length) return { status: "rejected", problems: cellProblems };

  const client = await pool.connect();
  const problems: ImportRowProblem[] = [];
  let open = false;

  const rollback = async () => {
    await client.query("ROLLBACK");
    open = false;
  };

  try {
    await client.query("BEGIN");
    open = true;
    const saver = prepare(client);

    for (const [index, row] of rows.entries()) {
      if (events.isCancelled()) {
        await rollback();
        return { status: "cancelled" };
      }

      await client.query("SAVEPOINT import_row");
      try {
        await saver.save(row);
        await client.query("RELEASE SAVEPOINT import_row");
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT import_row");
        problems.push({ sheet: row.sheet, rowNumber: row.rowNumber, message: explain(error) });
        saver.rowFailed?.(row);
      }
      events.progress(index + 1);
    }

    if (problems.length) {
      await rollback();
      return { status: "rejected", problems };
    }

    events.saving();
    if (events.isCancelled()) {
      await rollback();
      return { status: "cancelled" };
    }
    await saver.finish?.();
    await client.query("COMMIT");
    open = false;
    return { status: "imported", imported: rows.length };
  } catch (error) {
    if (open) await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/* ------------------------------------------------- main contact and address on a General tab */

/** General-tab columns for the main contact, and the Contacts-tab column each one stands for. */
const MAIN_CONTACT_COLUMNS: [string, string][] = [
  ["Contact Name", "Contact Name"],
  ["Contact Job Title", "Job Title"],
  ["Contact Email", "Email"],
  ["Contact Phone", "Phone"],
  ["Contact Mobile", "Mobile"],
];
/** General-tab columns for the main address; they have the same names as on the Locations tab. */
const MAIN_ADDRESS_COLUMNS = ["Location Name", "Address Line 1", "Address Line 2", "City", "County", "Postcode", "Country"];
/** Name the main address gets when Location Name is left empty. */
export const DEFAULT_LOCATION_NAME = "Head Office";

/**
 * The main contact and main address typed on a General row, as a Contacts row and a Locations row
 * (null when those columns are empty), so a simple file needs only the General tab.
 * `addressFlags` says what else the main address is, e.g. { "Billing Address": "Yes" }.
 */
export function mainContactAndAddress(values: Values, addressFlags: Values = {}): { contact: Values | null; address: Values | null } {
  const filled = (labels: string[]) => labels.some((l) => text(values[l]));

  let contact: Values | null = null;
  if (filled(MAIN_CONTACT_COLUMNS.map(([label]) => label))) {
    if (!text(values["Contact Name"])) throw new RowError("Contact Name is empty. Fill it in, or clear the other Contact columns.");
    contact = Object.fromEntries(MAIN_CONTACT_COLUMNS.map(([from, to]) => [to, values[from] ?? ""]));
    contact["Primary Contact"] = "Yes";
  }

  let address: Values | null = null;
  if (filled(MAIN_ADDRESS_COLUMNS)) {
    address = Object.fromEntries(MAIN_ADDRESS_COLUMNS.map((label) => [label, values[label] ?? ""]));
    address["Location Name"] = text(values["Location Name"]) ?? DEFAULT_LOCATION_NAME;
    address["Main Address"] = "Yes";
    Object.assign(address, addressFlags);
  }
  return { contact, address };
}
