// lib/services/data-migration/party-import.ts
// What the Customer, Supplier and SRM imports share. All are `parties` rows (with is_customer,
// is_supplier or is_srm_vendor), and all keep people in party_contacts, addresses in party_addresses, the links
// between them in party_address_contacts, and notes in `notes`.

import type { PoolClient } from "pg";

import { text } from "@/lib/import/values";
import {
  date,
  email,
  mainContactAndAddress,
  optionalYesNo,
  required,
  RowError,
  SetupLookups,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";

/** Which kind of party an import is for. Only these fixed values are ever put into SQL. */
export interface PartyRole {
  /** Column header the rows use to find their party, e.g. "Supplier Code" or "Customer Email". */
  codeLabel: string;
  /** parties column with the party's own code, e.g. CU0001. */
  codeColumn: "customer_code" | "supplier_code" | "srm_code";
  /** Rows find their party by its email (one per party in a company) instead of by its code. */
  linkByEmail?: boolean;
  /** Rows find their party by its Previous Code: its code in the system the company is moving from. */
  linkByPreviousCode?: boolean;
  /** One file with General, Contacts, Locations… tabs: messages name the tab to fix. */
  tabbed?: boolean;
  /** parties flag marking the role. */
  flag: "is_customer" | "is_supplier" | "is_srm_vendor";
  /** Word used in messages: "customer" or "supplier". */
  noun: string;
  /** notes.module for this kind of party. */
  notesModule: "customer" | "supplier" | "srm";
  /** How the notes screen for this kind of party stores a note. */
  noteColumns: (title: string, body: string) => { note: string; subject: string; description: string };
  /** Title used when the Title cell is empty. */
  defaultNoteTitle: string;
}

export interface Employee {
  id: string;
  label: string;
}

/** Lookups loaded once per import. */
export class PartyLookups extends SetupLookups {
  private parties = new Map<string, string | null>();
  /** Codes whose General row couldn't be saved in this run. */
  private failed = new Set<string>();
  private employees?: Map<string, Employee>;
  private baseCurrency?: string | null;

  constructor(
    client: PoolClient,
    companyId: string,
    readonly role: PartyRole,
  ) {
    super(client, companyId);
  }

  paymentTerm(name: string, module: "sales" | "purchases"): Promise<string> {
    const where = module === "sales" ? "Sales" : "Purchases";
    return this.find(
      `payment_terms_${module}`,
      `SELECT id, name AS key FROM payment_terms WHERE company_id = $1 AND module_type = $2`,
      [this.companyId, module],
      name,
      `Payment Terms "${name}" isn't set up for ${module}. Check Setup › ${where} › Payment Terms, or leave it empty.`,
    );
  }

  paymentMethod(name: string, module: "sales" | "purchases"): Promise<string> {
    const where = module === "sales" ? "Sales" : "Purchases";
    return this.find(
      `payment_method_${module}`,
      `SELECT id, name AS key FROM payment_method WHERE company_id = $1 AND module_type = $2`,
      [this.companyId, module],
      name,
      `Payment Method "${name}" isn't set up for ${module}. Check Setup › ${where} › Payment Method, or leave it empty.`,
    );
  }

  /** The company's own currency, used when a Currency cell is empty. */
  async ownCurrency(): Promise<string | null> {
    if (this.baseCurrency === undefined) {
      // The base currency in the company's currency list; older companies only have the code on the company.
      const { rows } = await this.client.query<{ currency_id: string | null }>(
        `SELECT COALESCE(
           (SELECT cc.currency_id FROM company_currencies cc
             WHERE cc.company_id = co.id AND cc.is_base AND cc.status = 1 LIMIT 1),
           co.currency_id,
           (SELECT c.id FROM currencies c WHERE UPPER(c.code) = UPPER(co.base_currency) LIMIT 1)
         ) AS currency_id
         FROM companies co WHERE co.id = $1`,
        [this.companyId],
      );
      this.baseCurrency = rows[0]?.currency_id ?? null;
    }
    return this.baseCurrency;
  }

  /** Finds an employee by code (EMP0001) or full name. */
  async employee(value: string, label: string): Promise<Employee> {
    if (!this.employees) {
      const { rows } = await this.client.query<{ id: string; employee_code: string | null; full_name: string }>(
        `SELECT id, employee_code, TRIM(CONCAT_WS(' ', first_name, last_name)) AS full_name
           FROM employees WHERE company_id = $1`,
        [this.companyId],
      );
      this.employees = new Map();
      for (const r of rows) {
        const employee = { id: r.id, label: r.employee_code ? `${r.employee_code}-${r.full_name}` : r.full_name };
        if (r.employee_code) this.employees.set(r.employee_code.toLowerCase(), employee);
        if (r.full_name) this.employees.set(r.full_name.toLowerCase(), employee);
      }
    }
    const found = this.employees.get(value.trim().toLowerCase());
    if (!found) throw new RowError(`${label} "${value}" isn't one of your employees. Use their name or employee code, or leave it empty.`);
    return found;
  }

  /** The party whose codeLabel value is this code, or null. */
  async party(code: string): Promise<string | null> {
    const key = code.toUpperCase();
    if (!this.parties.has(key)) {
      const { flag, codeColumn, linkByEmail, linkByPreviousCode, noun } = this.role;
      const linkColumn = linkByEmail ? "email" : linkByPreviousCode ? "previous_code" : codeColumn;
      const { rows } = await this.client.query<{ id: string; code: string | null; total: number }>(
        `SELECT id, ${codeColumn} AS code, COUNT(*) OVER ()::int AS total FROM parties
          WHERE company_id = $1 AND ${flag} AND UPPER(TRIM(${linkColumn})) = $2
          ORDER BY ${codeColumn} LIMIT 5`,
        [this.companyId, key.trim()],
      );
      if (rows.length > 1) {
        // Saved before emails had to be different: say which ones, so they can be told apart first.
        const total = rows[0].total;
        const codes = rows.map((r) => r.code ?? "no code").join(", ") + (total > rows.length ? ", …" : "");
        throw new RowError(
          `${total} ${noun}s already have the email ${code} (${codes}). Each ${noun} needs its own email, so change theirs on screen first.`,
        );
      }
      this.parties.set(key, rows[0]?.id ?? null);
    }
    return this.parties.get(key) ?? null;
  }

  remember(code: string, id: string) {
    this.parties.set(code.toUpperCase(), id);
  }

  forget(code: string) {
    this.parties.delete(code.toUpperCase());
  }

  /** Its General row failed: later rows for this code say so instead of "not found". */
  markFailed(code: string) {
    this.forget(code);
    this.failed.add(code.toUpperCase());
  }

  hasFailed(code: string): boolean {
    return this.failed.has(code.toUpperCase());
  }
}

const capital = (word: string) => `${word[0].toUpperCase()}${word.slice(1)}`;

/** The party a Contact/Location/Finance/Notes row belongs to. */
export async function findParty(lookups: PartyLookups, values: Values): Promise<{ id: string; code: string }> {
  const { codeLabel, noun, tabbed } = lookups.role;
  const code = required(values, codeLabel);
  const id = await lookups.party(code);
  if (id) return { id, code };
  if (!tabbed) throw new RowError(`There is no ${noun} with code ${code}. Import it in General first.`);
  if (lookups.hasFailed(code)) {
    throw new RowError(`Its ${noun} (${codeLabel} ${code}) couldn't be saved on the General tab. Fix that row first.`);
  }
  throw new RowError(`There is no ${noun} with ${codeLabel} ${code}. Add it on the General tab.`);
}

/** Names must be different within a role; says which party already has the name. */
export async function checkNameFree(
  client: PoolClient,
  lookups: PartyLookups,
  companyId: string,
  name: string,
  existingId: string | null,
) {
  const { flag, codeColumn, noun } = lookups.role;
  const clash = await client.query<{ code: string | null }>(
    `SELECT ${codeColumn} AS code FROM parties
      WHERE company_id = $1 AND ${flag} AND LOWER(TRIM(name)) = LOWER(TRIM($2))
        AND ($3::uuid IS NULL OR id <> $3::uuid)
      LIMIT 1`,
    [companyId, name, existingId],
  );
  if (clash.rows.length) {
    const other = clash.rows[0].code;
    throw new RowError(`Another ${noun} is already called "${name}"${other ? ` (code ${other})` : ""}. ${capital(noun)} names must be different.`);
  }
}

/* --------------------------------------------------------------------- Contact */

export async function saveContact(client: PoolClient, lookups: PartyLookups, values: Values) {
  const party = await findParty(lookups, values);
  const name = required(values, "Contact Name");
  const primary = optionalYesNo(values, "Primary Contact");
  const fields = [
    text(values["Job Title"]),
    email(values, "Email"),
    text(values["Phone"]),
    text(values["Mobile"]),
    text(values["Notes"]),
  ];

  if (primary) {
    await client.query(
      `UPDATE party_contacts SET is_primary = FALSE
        WHERE party_id = $1 AND is_primary AND LOWER(COALESCE(name, '')) <> LOWER($2)`,
      [party.id, name],
    );
  }

  const updated = await client.query(
    `UPDATE party_contacts SET
       job_title = COALESCE($3, job_title), email = COALESCE($4, email), phone = COALESCE($5, phone),
       mobile = COALESCE($6, mobile), notes = COALESCE($7, notes), is_primary = COALESCE($8, is_primary)
     WHERE id = (SELECT id FROM party_contacts
                  WHERE party_id = $1 AND LOWER(COALESCE(name, '')) = LOWER($2)
                  ORDER BY created_at LIMIT 1)`,
    [party.id, name, ...fields, primary],
  );
  if (updated.rowCount) return;

  await client.query(
    `INSERT INTO party_contacts (party_id, name, job_title, email, phone, mobile, notes, is_primary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [party.id, name, ...fields, primary ?? false],
  );
}

/* --------------------------------------------------------------------- Location */

export async function saveLocation(client: PoolClient, lookups: PartyLookups, values: Values) {
  const party = await findParty(lookups, values);
  const label = required(values, "Location Name");
  const main = optionalYesNo(values, "Main Address");
  const fields = [
    required(values, "Address Line 1"),
    text(values["Address Line 2"]),
    required(values, "City"),
    text(values["County"]),
    text(values["Country"]),
    required(values, "Postcode"),
    text(values["Phone"]),
    email(values, "Email"),
  ];
  const flags = [
    optionalYesNo(values, "Billing Address"),
    optionalYesNo(values, "Delivery Address"),
    optionalYesNo(values, "Collection Address"),
  ];

  if (main) {
    await client.query(
      `UPDATE party_addresses SET is_primary = FALSE
        WHERE party_id = $1 AND is_primary AND LOWER(COALESCE(label, '')) <> LOWER($2)`,
      [party.id, label],
    );
  }

  const updated = await client.query(
    `UPDATE party_addresses SET
       address_1 = $3, address_2 = COALESCE($4, address_2), city = $5, state = COALESCE($6, state),
       country = COALESCE($7, country), postcode = $8, phone = COALESCE($9, phone), email = COALESCE($10, email),
       is_primary = COALESCE($11, is_primary), is_billing = COALESCE($12, is_billing),
       is_shipping = COALESCE($13, is_shipping), is_collection = COALESCE($14, is_collection)
     WHERE id = (SELECT id FROM party_addresses
                  WHERE party_id = $1 AND LOWER(COALESCE(label, '')) = LOWER($2)
                  ORDER BY created_at LIMIT 1)`,
    [party.id, label, ...fields, main, ...flags],
  );
  if (updated.rowCount) return;

  const [address1, address2, city, county, country, postcode, phone, mail] = fields;
  await client.query(
    `INSERT INTO party_addresses (
       party_id, label, address_1, address_2, city, state, country, postcode, phone, email,
       is_primary, is_billing, is_shipping, is_collection
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      party.id, label, address1, address2, city, county, country ?? "United Kingdom", postcode, phone, mail,
      main ?? false, flags[0] ?? false, flags[1] ?? false, flags[2] ?? false,
    ],
  );
}

/* ---------------------------------------------------------- Contact Location Mapping */

export async function saveContactLocation(client: PoolClient, lookups: PartyLookups, values: Values) {
  const party = await findParty(lookups, values);
  const contactName = required(values, "Contact Name");
  const locationName = required(values, "Location Name");

  const contact = await client.query<{ id: string }>(
    `SELECT id FROM party_contacts WHERE party_id = $1 AND LOWER(COALESCE(name, '')) = LOWER($2) ORDER BY created_at LIMIT 1`,
    [party.id, contactName],
  );
  const { noun, tabbed } = lookups.role;
  if (!contact.rows.length) {
    throw new RowError(
      tabbed
        ? `${capital(noun)} ${party.code} has no contact called "${contactName}". Add it on the Contacts tab.`
        : `${party.code} has no contact called "${contactName}". Import it in Contact first.`,
    );
  }
  const address = await client.query<{ id: string }>(
    `SELECT id FROM party_addresses WHERE party_id = $1 AND LOWER(COALESCE(label, '')) = LOWER($2) ORDER BY created_at LIMIT 1`,
    [party.id, locationName],
  );
  if (!address.rows.length) {
    throw new RowError(
      tabbed
        ? `${capital(noun)} ${party.code} has no location called "${locationName}". Add it on the Locations tab.`
        : `${party.code} has no location called "${locationName}". Import it in Location first.`,
    );
  }

  await client.query(
    `INSERT INTO party_address_contacts (address_id, contact_id)
     SELECT $1, $2
      WHERE NOT EXISTS (SELECT 1 FROM party_address_contacts WHERE address_id = $1 AND contact_id = $2)`,
    [address.rows[0].id, contact.rows[0].id],
  );
}

/* ---------------------------------------------- main contact and address on the General tab */

/**
 * The main contact and address typed on a General row, saved as a Contacts row and a Locations row
 * would be (the contact as primary, the address as main) and linked to each other.
 */
export async function saveMainContactAndAddress(client: PoolClient, lookups: PartyLookups, values: Values, addressFlags: Values) {
  const { contact, address } = mainContactAndAddress(values, addressFlags);
  const key: Values = { [lookups.role.codeLabel]: values[lookups.role.codeLabel] ?? "" };
  if (contact) await saveContact(client, lookups, { ...key, ...contact });
  if (address) await saveLocation(client, lookups, { ...key, ...address });
  if (contact && address) {
    await saveContactLocation(client, lookups, { ...key, "Contact Name": contact["Contact Name"], "Location Name": address["Location Name"] });
  }
}

/* --------------------------------------------------------------------- Notes */

/** Rich-text notes: keep what was typed exactly as typed. */
export function asHtml(value: string): string {
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<p>${escaped.replace(/\r?\n/g, "<br>")}</p>`;
}

export async function saveNote(client: PoolClient, lookups: PartyLookups, user: ImportUser, values: Values) {
  const party = await findParty(lookups, values);
  const { notesModule, noteColumns, defaultNoteTitle } = lookups.role;
  const title = (text(values["Title"]) ?? defaultNoteTitle).slice(0, 255);
  const columns = noteColumns(title, required(values, "Note"));
  const day = date(values, "Note Date");

  const duplicate = await client.query(
    `SELECT 1 FROM notes
      WHERE company_id = $1 AND module = $2 AND record_id = $3 AND subject = $4 AND description = $5
        AND created_at::date = COALESCE($6::date, CURRENT_DATE)
      LIMIT 1`,
    [user.companyId, notesModule, party.id, columns.subject, columns.description, day],
  );
  if (duplicate.rowCount) return;

  await client.query(
    `INSERT INTO notes (company_id, module, record_id, note, subject, description, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date + TIME '12:00', NOW()))`,
    [user.companyId, notesModule, party.id, columns.note, columns.subject, columns.description, user.userId, day],
  );
}
