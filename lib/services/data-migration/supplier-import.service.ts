// lib/services/data-migration/supplier-import.service.ts
// Data Migration → Supplier and Supplier Prospects (SRM). Both are vendors with the same details,
// saved into the records the supplier and SRM screens use (parties with is_supplier or
// is_srm_vendor, party_contacts, party_addresses, party_address_contacts, notes).
//
// Each comes in one file with tabs: suppliers have General, Contacts, Locations, Contact Locations,
// Finance and Notes; supplier prospects have General, Contacts, Locations and Notes, like CRM prospects.
// A supplier is known by its email (one per supplier in a company). A supplier prospect is known by its
// Previous Code, its code in the system the company is moving from. New ones get their number
// (SU0001…, SRM0001…) from their number series, and the other tabs find their vendor by that email or code.
//
// All-or-nothing (see shared.ts). Importing the same file again is safe:
//   General          – matched on Supplier Email / Previous Code, updates that vendor
//   Contact          – matched on the email or code + Contact Name, updates that contact
//   Location         – matched on the email or code + Location Name, updates that address
//   Contact Location – a link that already exists is left as it is
//   Finance          – updates the supplier's finance details
//   Notes            – an identical note on the same day is not added twice
// Empty cells never wipe a value that is already saved.

import type { PoolClient } from "pg";

import { CUSTOMER_STATUSES } from "@/lib/data-migration/catalog";
import { normalise } from "@/lib/import/check";
import { text } from "@/lib/import/values";
import {
  checkNameFree,
  findParty,
  PartyLookups,
  saveContact,
  saveContactLocation,
  saveLocation,
  saveMainContactAndAddress,
  saveNote,
  type PartyRole,
} from "@/lib/services/data-migration/party-import";
import {
  amount,
  email,
  oneOf,
  required,
  RowError,
  runAllOrNothing,
  website,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const SUPPLIER_IMPORT_TARGETS = ["suppliers"] as const;
export type SupplierImportTarget = (typeof SUPPLIER_IMPORT_TARGETS)[number];

export const SRM_IMPORT_TARGETS = ["srm"] as const;
export type SrmImportTarget = (typeof SRM_IMPORT_TARGETS)[number];

type Part = "general" | "contact" | "location" | "contact_location" | "finance" | "notes";

const STATUSES = CUSTOMER_STATUSES;

/** The file's tabs, in the order they are saved, and the part each one is. */
const VENDOR_TABS: [string, Part][] = [
  ["General", "general"],
  ["Contacts", "contact"],
  ["Locations", "location"],
  ["Contact Locations", "contact_location"],
  ["Finance", "finance"],
  ["Notes", "notes"],
];
const partOf = (row: ImportRow): Part => VENDOR_TABS.find(([tab]) => normalise(tab) === normalise(row.sheet))?.[1] ?? "notes";
const tabOrder = (row: ImportRow) => VENDOR_TABS.findIndex(([, part]) => part === partOf(row));

interface VendorRole extends PartyRole {
  /** Column header with the vendor's name. */
  nameLabel: string;
  /**
   * Number series new vendors get their code from. `prefix`, when set, replaces the series' own prefix:
   * the SRM screen numbers vendors SRM0001, SRM0002… even where the series prefix is SR.
   */
  series: { module: string; prefix?: string };
}

/** A vendor's main address on the General tab is also where their invoices come from. */
const VENDOR_MAIN_ADDRESS = { "Billing Address": "Yes" };

// Both notes screens keep the text in note and description, the title in subject.
const vendorNote = (title: string, body: string) => ({ note: body, subject: title, description: body });

const SUPPLIER: VendorRole = {
  codeLabel: "Supplier Email",
  nameLabel: "Supplier Name",
  codeColumn: "supplier_code",
  linkByEmail: true,
  tabbed: true,
  flag: "is_supplier",
  noun: "supplier",
  notesModule: "supplier",
  noteColumns: vendorNote,
  defaultNoteTitle: "Untitled note",
  series: { module: "supplier" },
};

const SRM: VendorRole = {
  codeLabel: "Previous Code",
  nameLabel: "Vendor Name",
  codeColumn: "srm_code",
  linkByPreviousCode: true,
  tabbed: true,
  flag: "is_srm_vendor",
  noun: "supplier prospect",
  notesModule: "srm",
  noteColumns: vendorNote,
  defaultNoteTitle: "Untitled note",
  series: { module: "srm_vendor", prefix: "SRM" },
};

class Lookups extends PartyLookups {
  constructor(
    client: PoolClient,
    companyId: string,
    readonly role: VendorRole,
  ) {
    super(client, companyId, role);
  }

  postingGroup(name: string): Promise<string> {
    return this.find(
      "purchase_posting_groups",
      `SELECT id, name AS key FROM purchase_posting_groups WHERE company_id = $1`,
      [this.companyId],
      name,
      `Supplier Posting Group "${name}" isn't set up. Check Setup › Posting Groups, or leave it empty.`,
    );
  }

  payableBank(name: string): Promise<string> {
    return this.find(
      "bank_accounts",
      `SELECT id, TRIM(account_name) AS key FROM bank_accounts WHERE company_id = $1`,
      [this.companyId],
      name.trim(),
      `Payable Bank "${name}" isn't one of your bank accounts. Use its account name, or leave it empty.`,
    );
  }

  /** A ledger account by its code (e.g. 2510), exact name, or both as the dropdown shows them ("2510 - Trade Payables"). */
  async ledgerAccount(value: string): Promise<string> {
    const { rows } = await this.client.query<{ id: string }>(
      `SELECT id FROM chart_of_accounts
        WHERE company_id = $1 AND (code = $2 OR LOWER(name) = LOWER($2) OR LOWER(code || ' - ' || name) = LOWER($2))
        ORDER BY (code = $2) DESC LIMIT 1`,
      [this.companyId, value.trim()],
    );
    if (!rows.length) {
      throw new RowError(`Payable GL Account "${value}" isn't in your chart of accounts. Use its code, e.g. 2510, or leave it empty.`);
    }
    return rows[0].id;
  }
}

/* --------------------------------------------------------------------- General */

/** The next free number from the vendor's series, as its screen gives new vendors. */
async function nextVendorCode(client: PoolClient, companyId: string, role: VendorRole): Promise<string> {
  // Skips a number already taken, in case the series was set back after vendors were added.
  for (let tries = 0; tries < 1000; tries++) {
    const { rows } = await client.query<{ code: string | null }>(`SELECT get_next_sequence($1, $2) AS code`, [companyId, role.series.module]);
    const next = rows[0]?.code;
    if (!next) throw new RowError(`${role.noun[0].toUpperCase()}${role.noun.slice(1)} numbering isn't set up. Add a number series in Setup › Number Series.`);
    const code = role.series.prefix ? next.replace(/^\D*/, role.series.prefix) : next;
    const taken = await client.query(
      `SELECT 1 FROM parties WHERE company_id = $1 AND UPPER(${role.codeColumn}) = UPPER($2) LIMIT 1`,
      [companyId, code],
    );
    if (!taken.rowCount) return code;
  }
  throw new RowError(`Couldn't find a free ${role.noun} number. Check the number series in Setup.`);
}

/**
 * `key` is how the file knows the vendor: a supplier's email (also saved as their email), or a supplier
 * prospect's Previous Code (saved as previous_code; their email has its own column). Their code comes from the series.
 */
async function saveGeneral(client: PoolClient, lookups: Lookups, user: ImportUser, row: ImportRow, seen: Map<string, number>) {
  const values = row.values;
  const { codeLabel, nameLabel, codeColumn, flag, noun, linkByEmail } = lookups.role;
  const key = required(values, codeLabel);
  if (linkByEmail) email(values, codeLabel);
  const earlier = seen.get(key.toUpperCase());
  if (earlier !== undefined && earlier !== row.rowNumber) {
    throw new RowError(`${codeLabel} ${key} is already on General row ${earlier}. Each ${noun} needs its own ${linkByEmail ? "email" : "code"}.`);
  }
  seen.set(key.toUpperCase(), row.rowNumber);
  const name = required(values, nameLabel);
  const status = oneOf(text(values["Status"]), STATUSES, "Status")?.toLowerCase() ?? null;

  const currencyCode = text(values["Currency"]);
  const currencyId = currencyCode ? await lookups.currency(currencyCode) : null;
  const companyRegNo = text(values["Company Reg No"]);

  const fields = [
    linkByEmail ? key : email(values, "Email"),
    text(values["Phone"]),
    text(values["Mobile"]),
    website(values, "Website"),
    text(values["VAT Reg No"]),
    companyRegNo,
    text(values["Additional Information"]),
  ];

  const existingId = await lookups.party(key);
  await checkNameFree(client, lookups, user.companyId, name, existingId);

  if (!existingId) {
    const code = await nextVendorCode(client, user.companyId, lookups.role);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO parties (
         company_id, name, status,
         is_crm_lead, is_customer, is_supplier, is_srm_vendor, ${codeColumn},
         email, phone, mobile, website, supplier_vat_no, comp_reg_no, company_reg_no,
         additional_information, currency_id, previous_code, created_at, updated_at
       ) VALUES (
         $1, $2, $3,
         FALSE, FALSE, $4, $5, $6,
         $7, $8, $9, $10, $11, $12, $12,
         $13, $14, $15, NOW(), NOW()
       ) RETURNING id`,
      [
        user.companyId, name, status ?? "active", flag === "is_supplier", flag === "is_srm_vendor", code,
        ...fields, currencyId ?? (await lookups.ownCurrency()), linkByEmail ? null : key,
      ],
    );
    lookups.remember(key, rows[0].id);
    return;
  }

  await client.query(
    `UPDATE parties SET
       name = $3,
       status = COALESCE($4, status),
       email = COALESCE($5, email),
       phone = COALESCE($6, phone),
       mobile = COALESCE($7, mobile),
       website = COALESCE($8, website),
       supplier_vat_no = COALESCE($9, supplier_vat_no),
       comp_reg_no = COALESCE($10, comp_reg_no),
       company_reg_no = COALESCE($10, company_reg_no),
       additional_information = COALESCE($11, additional_information),
       currency_id = COALESCE($12, currency_id),
       updated_at = NOW()
     WHERE id = $1 AND company_id = $2`,
    [existingId, user.companyId, name, status, ...fields, currencyId],
  );
}

/* --------------------------------------------------------------------- Finance */

async function saveFinance(client: PoolClient, lookups: Lookups, values: Values) {
  const vendor = await findParty(lookups, values);

  const termsName = text(values["Payment Terms"]);
  const methodName = text(values["Payment Method"]);
  const groupName = text(values["Supplier Posting Group"]);
  const vatName = text(values["VAT Business Group"]);
  const bankName = text(values["Payable Bank"]);
  const ledgerName = text(values["Payable GL Account"]);
  const terms = termsName ? await lookups.paymentTerm(termsName, "purchases") : null;
  const method = methodName ? await lookups.paymentMethod(methodName, "purchases") : null;
  const postingGroup = groupName ? await lookups.postingGroup(groupName) : null;
  const vatGroup = vatName ? await lookups.vatGroup(vatName) : null;
  const payableBank = bankName ? await lookups.payableBank(bankName) : null;
  const ledger = ledgerName ? await lookups.ledgerAccount(ledgerName) : null;

  await client.query(
    `UPDATE parties SET
       payment_terms = COALESCE($2, payment_terms),
       payment_method = COALESCE($3, payment_method),
       credit_limit = COALESCE($4, credit_limit),
       purchase_posting_group_id = COALESCE($5::uuid, purchase_posting_group_id),
       vat_business_group_id = COALESCE($6::uuid, vat_business_group_id),
       posting_group = COALESCE($6::text, posting_group),
       payable_bank = COALESCE($7, payable_bank),
       gl_account_payable = COALESCE($8, gl_account_payable),
       finance_contact_person = COALESCE($9, finance_contact_person),
       finance_email = COALESCE($10, finance_email),
       finance_phone = COALESCE($11, finance_phone),
       bank_name = COALESCE($12, bank_name),
       bank_account_name = COALESCE($13, bank_account_name),
       bank_sort_code = COALESCE($14, bank_sort_code),
       bank_account_no = COALESCE($15, bank_account_no),
       bank_iban = COALESCE($16, bank_iban),
       bank_swift_bic = COALESCE($17, bank_swift_bic),
       updated_at = NOW()
     WHERE id = $1`,
    [
      vendor.id, terms, method, amount(values, "Credit Limit"), postingGroup, vatGroup, payableBank, ledger,
      text(values["Finance Contact"]), email(values, "Finance Email"), text(values["Finance Phone"]),
      text(values["Bank Name"]), text(values["Bank Account Name"]), text(values["Sort Code"]),
      text(values["Account No"]), text(values["IBAN"]), text(values["SWIFT/BIC"]),
    ],
  );
}

/* --------------------------------------------------------------------- run */

/** Saves the whole file, every tab: every row, or none (see shared.ts). */
function importVendorFile(role: VendorRole, target: string, rows: ImportRow[], user: ImportUser, events: ImportRunEvents): Promise<ImportResult> {
  // General first, then the tabs that point at it; rows keep their order within a tab.
  const ordered = [...rows].sort((a, b) => tabOrder(a) - tabOrder(b));

  return runAllOrNothing(target, ordered, events, (client) => {
    const lookups = new Lookups(client, user.companyId, role);
    /** Vendor email → General row it is on. */
    const seen = new Map<string, number>();
    return {
      save: async (row) => {
        switch (partOf(row)) {
          case "general":
            await saveGeneral(client, lookups, user, row, seen);
            return saveMainContactAndAddress(client, lookups, row.values, VENDOR_MAIN_ADDRESS);
          case "contact":
            return saveContact(client, lookups, row.values);
          case "location":
            return saveLocation(client, lookups, row.values);
          case "contact_location":
            return saveContactLocation(client, lookups, row.values);
          case "finance":
            return saveFinance(client, lookups, row.values);
          case "notes":
            return saveNote(client, lookups, user, row.values);
        }
      },
      // A failed General row may have been remembered as saved; forget it so later rows explain why.
      rowFailed: (row) => {
        const key = partOf(row) === "general" ? text(row.values[role.codeLabel]) : null;
        if (key) lookups.markFailed(key);
      },
    };
  });
}

export function importSupplierRows(
  target: SupplierImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return importVendorFile(SUPPLIER, target, rows, user, events);
}

export function importSrmRows(target: SrmImportTarget, rows: ImportRow[], user: ImportUser, events: ImportRunEvents): Promise<ImportResult> {
  return importVendorFile(SRM, target, rows, user, events);
}
