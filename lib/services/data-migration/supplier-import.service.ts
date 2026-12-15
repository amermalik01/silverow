// lib/services/data-migration/supplier-import.service.ts
// Data Migration → Supplier and Supplier Prospects (SRM). Both are vendors with the same details:
// saves rows from the General, Contact, Location, Contact Location Mapping, Finance and Notes
// templates into the records the supplier and SRM screens use (parties with is_supplier or
// is_srm_vendor, party_contacts, party_addresses, party_address_contacts, notes).
//
// All-or-nothing (see shared.ts). Importing the same file again is safe:
//   General          – matched on Supplier/Vendor Code, updates that vendor
//   Contact          – matched on the code + Contact Name, updates that contact
//   Location         – matched on the code + Location Name, updates that address
//   Contact Location – a link that already exists is left as it is
//   Finance          – updates the supplier's finance details
//   Notes            – an identical note on the same day is not added twice
// Empty cells never wipe a value that is already saved.

import type { PoolClient } from "pg";

import { text } from "@/lib/import/values";
import {
  checkNameFree,
  findParty,
  PartyLookups,
  saveContact,
  saveContactLocation,
  saveLocation,
  saveNote,
  type PartyRole,
} from "@/lib/services/data-migration/party-import";
import {
  amount,
  email,
  moveNumberSeriesPast,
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

export const SUPPLIER_IMPORT_TARGETS = [
  "supplier_general",
  "supplier_contact",
  "supplier_location",
  "supplier_contact_location",
  "supplier_finance",
  "supplier_notes",
] as const;
export type SupplierImportTarget = (typeof SUPPLIER_IMPORT_TARGETS)[number];

export const SRM_IMPORT_TARGETS = [
  "srm_general",
  "srm_contact",
  "srm_location",
  "srm_contact_location",
  "srm_finance",
  "srm_notes",
] as const;
export type SrmImportTarget = (typeof SRM_IMPORT_TARGETS)[number];

type Part = "general" | "contact" | "location" | "contact_location" | "finance" | "notes";

const STATUSES = ["Active", "Inactive", "Suspended"] as const;

interface VendorRole extends PartyRole {
  /** Column header with the vendor's name. */
  nameLabel: string;
  /** Number series the vendor codes come from, and other prefixes its screen numbers with. */
  series: { module: string; otherPrefixes: string[] };
}

// Both notes screens keep the text in note and description, the title in subject.
const vendorNote = (title: string, body: string) => ({ note: body, subject: title, description: body });

const SUPPLIER: VendorRole = {
  codeLabel: "Supplier Code",
  nameLabel: "Supplier Name",
  codeColumn: "supplier_code",
  flag: "is_supplier",
  noun: "supplier",
  notesModule: "supplier",
  noteColumns: vendorNote,
  defaultNoteTitle: "Untitled note",
  series: { module: "supplier", otherPrefixes: [] },
};

const SRM: VendorRole = {
  codeLabel: "Vendor Code",
  nameLabel: "Vendor Name",
  codeColumn: "srm_code",
  flag: "is_srm_vendor",
  noun: "supplier prospect",
  notesModule: "srm",
  noteColumns: vendorNote,
  defaultNoteTitle: "Untitled note",
  // The SRM series prefix is SR, but its screen numbers vendors SRM0001, SRM0002…
  series: { module: "srm_vendor", otherPrefixes: ["SRM"] },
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

  /** A ledger account by its code (e.g. 2510) or exact name. */
  async ledgerAccount(value: string): Promise<string> {
    const { rows } = await this.client.query<{ id: string }>(
      `SELECT id FROM chart_of_accounts
        WHERE company_id = $1 AND (code = $2 OR LOWER(name) = LOWER($2))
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

async function saveGeneral(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values): Promise<string> {
  const { codeLabel, nameLabel, codeColumn, flag } = lookups.role;
  const code = required(values, codeLabel);
  const name = required(values, nameLabel);
  const status = oneOf(text(values["Status"]), STATUSES, "Status")?.toLowerCase() ?? null;

  const currencyCode = text(values["Currency"]);
  const currencyId = currencyCode ? await lookups.currency(currencyCode) : null;
  const companyRegNo = text(values["Company Reg No"]);

  const fields = [
    email(values, "Email"),
    text(values["Phone"]),
    text(values["Mobile"]),
    website(values, "Website"),
    text(values["VAT Reg No"]),
    companyRegNo,
    text(values["Additional Information"]),
  ];

  const existingId = await lookups.party(code);
  await checkNameFree(client, lookups, user.companyId, name, existingId);

  if (!existingId) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO parties (
         company_id, name, status,
         is_crm_lead, is_customer, is_supplier, is_srm_vendor, ${codeColumn},
         email, phone, mobile, website, supplier_vat_no, comp_reg_no, company_reg_no,
         additional_information, currency_id, created_at, updated_at
       ) VALUES (
         $1, $2, $3,
         FALSE, FALSE, $4, $5, $6,
         $7, $8, $9, $10, $11, $12, $12,
         $13, $14, NOW(), NOW()
       ) RETURNING id`,
      [
        user.companyId, name, status ?? "active", flag === "is_supplier", flag === "is_srm_vendor", code,
        ...fields, currencyId ?? (await lookups.ownCurrency()),
      ],
    );
    lookups.remember(code, rows[0].id);
    return code;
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
  return code;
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

/** Saves the whole file: every row, or none (see shared.ts). */
function importVendorRows(
  role: VendorRole,
  target: string,
  part: Part,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return runAllOrNothing(target, rows, events, (client) => {
    const lookups = new Lookups(client, user.companyId, role);
    const savedCodes: string[] = [];
    return {
      save: async ({ values }) => {
        switch (part) {
          case "general":
            savedCodes.push(await saveGeneral(client, lookups, user, values));
            break;
          case "contact":
            return saveContact(client, lookups, values);
          case "location":
            return saveLocation(client, lookups, values);
          case "contact_location":
            return saveContactLocation(client, lookups, values);
          case "finance":
            return saveFinance(client, lookups, values);
          case "notes":
            return saveNote(client, lookups, user, values);
        }
      },
      // A failed General row may have been remembered as saved; forget it so later rows look it up again.
      rowFailed: (row) => {
        const code = part === "general" ? text(row.values[role.codeLabel]) : null;
        if (code) lookups.forget(code);
      },
      finish: () => moveNumberSeriesPast(client, user.companyId, role.series.module, savedCodes, role.series.otherPrefixes),
    };
  });
}

export function importSupplierRows(
  target: SupplierImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return importVendorRows(SUPPLIER, target, target.slice("supplier_".length) as Part, rows, user, events);
}

export function importSrmRows(
  target: SrmImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return importVendorRows(SRM, target, target.slice("srm_".length) as Part, rows, user, events);
}
