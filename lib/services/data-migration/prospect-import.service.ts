// lib/services/data-migration/prospect-import.service.ts
// Data Migration → Prospects (CRM): one file with four tabs – General, Contacts, Locations and Notes.
//
// A prospect is known by its Previous Code: its code in the system the company is moving from.
// New prospects get their own number (PT0001…) from the prospect number series, just as when
// they are added on screen. The other tabs find their prospect by that Previous Code.
//
// All-or-nothing: the whole file is saved in one transaction. If any row fails, or the person
// cancels, everything is rolled back and every problem row is reported. Importing the same file again is safe:
//   General   – matched on Previous Code, updates that prospect
//   Contacts  – matched on Previous Code + Contact Name, updates that contact
//   Locations – matched on Previous Code + Location Name, updates that address
//   Notes     – an identical note on the same day is not added twice
// Empty cells never wipe a value that is already saved.

import type { PoolClient } from "pg";

import { PROSPECT_PRIORITIES, PROSPECT_STATUSES } from "@/lib/data-migration/catalog";
import { normalise } from "@/lib/import/check";
import { text } from "@/lib/import/values";
import {
  amount,
  date,
  email,
  mainContactAndAddress,
  oneOf,
  optionalYesNo,
  required,
  RowError,
  runAllOrNothing,
  SetupLookups,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const PROSPECT_IMPORT_TARGETS = ["crm_prospects"] as const;
export type ProspectImportTarget = (typeof PROSPECT_IMPORT_TARGETS)[number];

/** Tabs in the order they are saved: prospects first, so the other tabs can find them. */
const TABS = ["General", "Contacts", "Locations", "Notes"] as const;
type Tab = (typeof TABS)[number];

const tabOf = (row: ImportRow): Tab | undefined => TABS.find((t) => normalise(t) === normalise(row.sheet));

interface ProspectRef {
  id: string;
  prospectNo: string;
  status: string;
  converted: boolean;
}

/** Lookups loaded once per import. */
class Lookups extends SetupLookups {
  private prospects = new Map<string, ProspectRef | null>();

  /** Returns the source as it is spelled in Setup. */
  async sourceName(name: string): Promise<string> {
    const id = await this.source(name);
    const { rows } = await this.client.query<{ name: string }>(`SELECT name FROM crm_sources WHERE id = $1`, [id]);
    return rows[0]?.name ?? name;
  }

  /** The prospect with this Previous Code, or null. */
  async prospect(previousCode: string): Promise<ProspectRef | null> {
    const key = previousCode.toUpperCase();
    if (!this.prospects.has(key)) {
      const { rows } = await this.client.query<{ id: string; prospect_no: string; status: string; converted_party_id: string | null }>(
        `SELECT id, prospect_no, status, converted_party_id FROM prospects
          WHERE company_id = $1 AND UPPER(previous_code) = $2 LIMIT 1`,
        [this.companyId, key],
      );
      const row = rows[0];
      this.prospects.set(
        key,
        row ? { id: row.id, prospectNo: row.prospect_no, status: row.status, converted: !!row.converted_party_id } : null,
      );
    }
    return this.prospects.get(key) ?? null;
  }

  remember(previousCode: string, ref: ProspectRef) {
    this.prospects.set(previousCode.toUpperCase(), ref);
  }

  forget(previousCode: string) {
    this.prospects.delete(previousCode.toUpperCase());
  }
}

/** What the run knows about the General tab so far, to explain problems on the other tabs. */
interface GeneralTab {
  /** Previous Code → General row it is on. */
  seen: Map<string, number>;
  /** Previous Codes whose General row couldn't be saved. */
  failed: Set<string>;
}

/* --------------------------------------------------------------------- helpers */

async function findProspect(lookups: Lookups, general: GeneralTab, values: Values): Promise<ProspectRef> {
  const code = required(values, "Previous Code");
  const prospect = await lookups.prospect(code);
  if (!prospect) {
    if (general.failed.has(code.toUpperCase())) {
      throw new RowError(`Its prospect (Previous Code ${code}) couldn't be saved on the General tab. Fix that row first.`);
    }
    throw new RowError(`There is no prospect with Previous Code ${code}. Add it on the General tab.`);
  }
  if (prospect.converted) throw new RowError(`Prospect ${prospect.prospectNo} (${code}) is already a customer, so it can't be changed here.`);
  return prospect;
}

/** The next free prospect number from the prospect series, as the Prospects screen does. */
async function nextProspectNo(client: PoolClient, companyId: string): Promise<string> {
  // Skips a number already taken, in case the series was set back after prospects were added.
  for (let tries = 0; tries < 1000; tries++) {
    const { rows } = await client.query<{ code: string | null }>(`SELECT get_next_sequence($1, $2) AS code`, [companyId, "prospect"]);
    const code = rows[0]?.code;
    if (!code) throw new RowError("Prospect numbering isn't set up. Add a prospect number series in Setup › Number Series.");
    const taken = await client.query(`SELECT 1 FROM prospects WHERE company_id = $1 AND prospect_no = $2 LIMIT 1`, [companyId, code]);
    if (!taken.rowCount) return code;
  }
  throw new RowError("Couldn't find a free prospect number. Check the prospect number series in Setup.");
}

/* --------------------------------------------------------------------- General */

async function saveGeneral(client: PoolClient, lookups: Lookups, general: GeneralTab, user: ImportUser, row: ImportRow) {
  const values = row.values;
  const code = required(values, "Previous Code");
  const earlier = general.seen.get(code.toUpperCase());
  if (earlier !== undefined && earlier !== row.rowNumber) {
    throw new RowError(`Previous Code ${code} is already on General row ${earlier}. Each prospect needs its own code.`);
  }
  general.seen.set(code.toUpperCase(), row.rowNumber);
  const name = required(values, "Company Name");

  const status = oneOf(text(values["Status"]), PROSPECT_STATUSES, "Status");
  const priority = oneOf(text(values["Priority"]), PROSPECT_PRIORITIES, "Priority");
  const dealValue = amount(values, "Estimated Deal Value");

  const currencyCode = text(values["Currency"]);
  const vatName = text(values["VAT Business Group"]);
  const sourceName = text(values["Source"]);
  const currencyId = currencyCode ? await lookups.currency(currencyCode) : null;
  const vatGroupId = vatName ? await lookups.vatGroup(vatName) : null;
  const source = sourceName ? await lookups.sourceName(sourceName) : null;
  const followUp = date(values, "Next Follow-up Date");
  const lostReason = text(values["Lost Reason"]);

  const existing = await lookups.prospect(code);

  if (!existing) {
    const finalStatus = status ?? "New";
    const prospectNo = await nextProspectNo(client, user.companyId);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO prospects (
         company_id, prospect_no, previous_code, company_name, website, status, source, priority,
         estimated_deal_value, currency_id, vat_business_group_id, next_follow_up_at,
         description, lost_reason, created_by, updated_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)
       RETURNING id`,
      [
        user.companyId, prospectNo, code, name, text(values["Website"]), finalStatus, source, priority ?? "Medium",
        dealValue ?? 0, currencyId, vatGroupId, followUp, text(values["Description"]),
        finalStatus === "Lost" ? lostReason : null, user.userId,
      ],
    );
    await client.query(
      `INSERT INTO prospect_status_history (company_id, prospect_id, previous_status, new_status, changed_by, remarks)
       VALUES ($1, $2, NULL, $3, $4, 'Imported from Excel.')`,
      [user.companyId, rows[0].id, finalStatus, user.userId],
    );
    lookups.remember(code, { id: rows[0].id, prospectNo, status: finalStatus, converted: false });
    return;
  }

  if (existing.converted) throw new RowError(`Prospect ${existing.prospectNo} (${code}) is already a customer, so it can't be changed here.`);

  const finalStatus = status ?? existing.status;
  await client.query(
    `UPDATE prospects SET
       company_name = $3,
       website = COALESCE($4, website),
       status = $5::varchar,
       source = COALESCE($6, source),
       priority = COALESCE($7, priority),
       estimated_deal_value = COALESCE($8, estimated_deal_value),
       currency_id = COALESCE($9, currency_id),
       vat_business_group_id = COALESCE($10, vat_business_group_id),
       next_follow_up_at = COALESCE($11, next_follow_up_at),
       description = COALESCE($12, description),
       lost_reason = CASE WHEN $5::varchar = 'Lost' THEN COALESCE($13, lost_reason) ELSE NULL END,
       updated_by = $14,
       updated_at = NOW()
     WHERE id = $1 AND company_id = $2`,
    [
      existing.id, user.companyId, name, text(values["Website"]), finalStatus, source, priority,
      dealValue, currencyId, vatGroupId, followUp, text(values["Description"]), lostReason, user.userId,
    ],
  );
  if (finalStatus !== existing.status) {
    await client.query(
      `INSERT INTO prospect_status_history (company_id, prospect_id, previous_status, new_status, changed_by, remarks)
       VALUES ($1, $2, $3, $4, $5, 'Updated from Excel import.')`,
      [user.companyId, existing.id, existing.status, finalStatus, user.userId],
    );
    lookups.remember(code, { ...existing, status: finalStatus });
  }
}

/* --------------------------------------------------------------------- Contacts */

async function saveContact(client: PoolClient, prospect: ProspectRef, user: ImportUser, values: Values) {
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
      `UPDATE prospect_contacts SET is_primary = FALSE, updated_at = NOW()
        WHERE company_id = $1 AND prospect_id = $2 AND is_primary AND LOWER(name) <> LOWER($3)`,
      [user.companyId, prospect.id, name],
    );
  }

  const updated = await client.query(
    `UPDATE prospect_contacts SET
       job_title = COALESCE($4, job_title), email = COALESCE($5, email), phone = COALESCE($6, phone),
       mobile = COALESCE($7, mobile), notes = COALESCE($8, notes),
       is_primary = COALESCE($9, is_primary), updated_at = NOW()
     WHERE id = (SELECT id FROM prospect_contacts
                  WHERE company_id = $1 AND prospect_id = $2 AND LOWER(name) = LOWER($3)
                  ORDER BY created_at LIMIT 1)`,
    [user.companyId, prospect.id, name, ...fields, primary],
  );
  if (updated.rowCount) return;

  await client.query(
    `INSERT INTO prospect_contacts (company_id, prospect_id, name, job_title, email, phone, mobile, notes, is_primary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [user.companyId, prospect.id, name, ...fields, primary ?? false],
  );
}

/* --------------------------------------------------------------------- Locations */

async function saveLocation(client: PoolClient, prospect: ProspectRef, user: ImportUser, values: Values) {
  const label = required(values, "Location Name");
  const main = optionalYesNo(values, "Main Address");
  const fields = [
    required(values, "Address Line 1"),
    text(values["Address Line 2"]),
    text(values["City"]),
    text(values["County"]),
    text(values["Country"]),
    text(values["Postcode"]),
    text(values["Phone"]),
    email(values, "Email"),
  ];
  const billing = optionalYesNo(values, "Billing Address");
  const delivery = optionalYesNo(values, "Delivery Address");

  if (main) {
    await client.query(
      `UPDATE prospect_addresses SET is_primary = FALSE, updated_at = NOW()
        WHERE company_id = $1 AND prospect_id = $2 AND is_primary AND LOWER(COALESCE(label, '')) <> LOWER($3)`,
      [user.companyId, prospect.id, label],
    );
  }

  const updated = await client.query(
    `UPDATE prospect_addresses SET
       address_1 = $4, address_2 = COALESCE($5, address_2), city = COALESCE($6, city), state = COALESCE($7, state),
       country = COALESCE($8, country), postcode = COALESCE($9, postcode), phone = COALESCE($10, phone),
       email = COALESCE($11, email), is_primary = COALESCE($12, is_primary),
       is_billing = COALESCE($13, is_billing), is_shipping = COALESCE($14, is_shipping), updated_at = NOW()
     WHERE id = (SELECT id FROM prospect_addresses
                  WHERE company_id = $1 AND prospect_id = $2 AND LOWER(COALESCE(label, '')) = LOWER($3)
                  ORDER BY created_at LIMIT 1)`,
    [user.companyId, prospect.id, label, ...fields, main, billing, delivery],
  );
  if (updated.rowCount) return;

  await client.query(
    `INSERT INTO prospect_addresses (
       company_id, prospect_id, label, address_1, address_2, city, state, country, postcode, phone, email,
       is_primary, is_billing, is_shipping
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [user.companyId, prospect.id, label, ...fields, main ?? false, billing ?? false, delivery ?? false],
  );
}

/* --------------------------------------------------------------------- Notes */

async function saveNote(client: PoolClient, prospect: ProspectRef, user: ImportUser, values: Values) {
  const content = required(values, "Note");
  const title = text(values["Title"]) ?? "General Note Entry";
  const day = date(values, "Note Date");
  const author = text(values["Written By"]) ?? user.userName;

  const duplicate = await client.query(
    `SELECT 1 FROM prospect_notes
      WHERE company_id = $1 AND prospect_id = $2 AND content = $3 AND title = $4
        AND created_at::date = COALESCE($5::date, CURRENT_DATE)
      LIMIT 1`,
    [user.companyId, prospect.id, content, title, day],
  );
  if (duplicate.rowCount) return;

  await client.query(
    `INSERT INTO prospect_notes (company_id, prospect_id, author_id, author, title, content, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE(($7::date + TIME '12:00')::timestamptz, NOW()))`,
    [user.companyId, prospect.id, user.userId, author.slice(0, 255), title.slice(0, 255), content, day],
  );
}

/* --------------------------------------------------------------------- run */

/** Saves the whole file, every tab: every row, or none (see shared.ts). */
export function importProspectRows(
  target: ProspectImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  // General first, then the tabs that point at it; rows keep their order within a tab.
  const ordered = [...rows].sort((a, b) => TABS.indexOf(tabOf(a) ?? "Notes") - TABS.indexOf(tabOf(b) ?? "Notes"));

  return runAllOrNothing(target, ordered, events, (client) => {
    const lookups = new Lookups(client, user.companyId);
    const general: GeneralTab = { seen: new Map(), failed: new Set() };
    return {
      save: async (row) => {
        const tab = tabOf(row);
        if (tab === "General") {
          await saveGeneral(client, lookups, general, user, row);
          // The main contact and address typed on the General row, saved as the other tabs would.
          const { contact, address } = mainContactAndAddress(row.values, { "Billing Address": "Yes", "Delivery Address": "Yes" });
          if (!contact && !address) return;
          const prospect = await findProspect(lookups, general, row.values);
          if (contact) await saveContact(client, prospect, user, contact);
          if (address) await saveLocation(client, prospect, user, address);
          return;
        }
        const prospect = await findProspect(lookups, general, row.values);
        if (tab === "Contacts") return saveContact(client, prospect, user, row.values);
        if (tab === "Locations") return saveLocation(client, prospect, user, row.values);
        return saveNote(client, prospect, user, row.values);
      },
      // A failed General row may have been remembered as saved; forget it so later rows explain why.
      rowFailed: (row) => {
        const code = tabOf(row) === "General" ? text(row.values["Previous Code"]) : null;
        if (code) {
          lookups.forget(code);
          general.failed.add(code.toUpperCase());
        }
      },
    };
  });
}
