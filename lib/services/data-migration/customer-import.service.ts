// lib/services/data-migration/customer-import.service.ts
// Data Migration → Customers: one file with six tabs – General, Contacts, Locations,
// Contact Locations, Finance and Notes – saved into the same records a converted prospect creates
// (parties with is_customer, party_contacts, party_addresses, party_address_contacts, notes).
//
// A customer is known by its email: in one company, each customer has its own.
// New customers get their own number (CU0001…) from the customer number series, just as when
// they are added on screen. The other tabs find their customer by that Customer Email.
//
// All-or-nothing (see shared.ts). Importing the same file again is safe:
//   General           – matched on Customer Email, updates that customer
//   Contacts          – matched on Customer Email + Contact Name, updates that contact
//   Locations         – matched on Customer Email + Location Name, updates that address
//   Contact Locations – a link that already exists is left as it is
//   Finance           – updates the customer's finance details
//   Notes             – an identical note on the same day is not added twice
// Empty cells never wipe a value that is already saved.

import type { PoolClient } from "pg";

import { CUSTOMER_STATUSES } from "@/lib/data-migration/catalog";
import { normalise } from "@/lib/import/check";
import { text } from "@/lib/import/values";
import {
  asHtml,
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

export const CUSTOMER_IMPORT_TARGETS = ["customers"] as const;
export type CustomerImportTarget = (typeof CUSTOMER_IMPORT_TARGETS)[number];

/** Tabs in the order they are saved: customers first, then what points at them. */
const TABS = ["General", "Contacts", "Locations", "Contact Locations", "Finance", "Notes"] as const;
type Tab = (typeof TABS)[number];

const tabOf = (row: ImportRow): Tab | undefined => TABS.find((t) => normalise(t) === normalise(row.sheet));

const CUSTOMER: PartyRole = {
  codeLabel: "Customer Email",
  codeColumn: "customer_code",
  linkByEmail: true,
  tabbed: true,
  flag: "is_customer",
  noun: "customer",
  notesModule: "customer",
  // The customer notes screen keeps the title in note/subject and the text as rich text.
  noteColumns: (title, body) => ({ note: title, subject: title, description: asHtml(body) }),
  defaultNoteTitle: "General Note",
};

class Lookups extends PartyLookups {
  postingGroup(name: string): Promise<string> {
    return this.find(
      "sales_posting_groups",
      `SELECT id, name AS key FROM sales_posting_groups WHERE company_id = $1`,
      [this.companyId],
      name,
      `Customer Posting Group "${name}" isn't set up. Check Setup › Posting Groups, or leave it empty.`,
    );
  }
}

/** The next free customer number from the customer series, as the customer screens do. */
async function nextCustomerCode(client: PoolClient, companyId: string): Promise<string> {
  // Skips a number already taken, in case the series was set back after customers were added.
  for (let tries = 0; tries < 1000; tries++) {
    const { rows } = await client.query<{ code: string | null }>(`SELECT get_next_sequence($1, $2) AS code`, [companyId, "customer"]);
    const code = rows[0]?.code;
    if (!code) throw new RowError("Customer numbering isn't set up. Add a customer number series in Setup › Number Series.");
    const taken = await client.query(
      `SELECT 1 FROM parties WHERE company_id = $1 AND UPPER(customer_code) = UPPER($2) LIMIT 1`,
      [companyId, code],
    );
    if (!taken.rowCount) return code;
  }
  throw new RowError("Couldn't find a free customer number. Check the customer number series in Setup.");
}

/* --------------------------------------------------------------------- General */

async function saveGeneral(client: PoolClient, lookups: Lookups, seen: Map<string, number>, user: ImportUser, row: ImportRow) {
  const values = row.values;
  const customerEmail = required(values, "Customer Email");
  email(values, "Customer Email");
  const earlier = seen.get(customerEmail.toUpperCase());
  if (earlier !== undefined && earlier !== row.rowNumber) {
    throw new RowError(`Customer Email ${customerEmail} is already on General row ${earlier}. Each customer needs its own email.`);
  }
  seen.set(customerEmail.toUpperCase(), row.rowNumber);

  const name = required(values, "Customer Name");
  const status = oneOf(text(values["Status"]), CUSTOMER_STATUSES, "Status")?.toLowerCase() ?? null;

  const currencyCode = text(values["Currency"]);
  const currencyId = currencyCode ? await lookups.currency(currencyCode) : null;
  const salespersonValue = text(values["Salesperson"]);
  const salesperson = salespersonValue ? await lookups.employee(salespersonValue, "Salesperson") : null;
  const companyRegNo = text(values["Company Reg No"]);

  const fields = [
    text(values["Phone"]),
    text(values["Mobile"]),
    website(values, "Website"),
    text(values["VAT Reg No"]),
    companyRegNo,
    salesperson?.id ?? null,
    salesperson?.label ?? null,
    text(values["Additional Information"]),
  ];

  const existingId = await lookups.party(customerEmail);

  await checkNameFree(client, lookups, user.companyId, name, existingId);

  if (!existingId) {
    const customerCode = await nextCustomerCode(client, user.companyId);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO parties (
         company_id, name, type, status,
         is_crm_lead, is_srm_vendor, is_customer, is_supplier, customer_code,
         email, phone, mobile, website, vat_reg_no, comp_reg_no, company_reg_no,
         assign_person_id, assign_person, additional_information, currency_id,
         created_at, updated_at
       ) VALUES (
         $1, $2, 'customer', $3,
         FALSE, FALSE, TRUE, FALSE, $4,
         $5, $6, $7, $8, $9, $10, $10,
         $11, $12, $13, $14,
         NOW(), NOW()
       ) RETURNING id`,
      [user.companyId, name, status ?? "active", customerCode, customerEmail, ...fields, currencyId ?? (await lookups.ownCurrency())],
    );
    lookups.remember(customerEmail, rows[0].id);
    return;
  }

  await client.query(
    `UPDATE parties SET
       name = $3,
       status = COALESCE($4, status),
       phone = COALESCE($5, phone),
       mobile = COALESCE($6, mobile),
       website = COALESCE($7, website),
       vat_reg_no = COALESCE($8, vat_reg_no),
       comp_reg_no = COALESCE($9, comp_reg_no),
       company_reg_no = COALESCE($9, company_reg_no),
       assign_person_id = COALESCE($10, assign_person_id),
       assign_person = COALESCE($11, assign_person),
       additional_information = COALESCE($12, additional_information),
       currency_id = COALESCE($13, currency_id),
       updated_at = NOW()
     WHERE id = $1 AND company_id = $2`,
    [existingId, user.companyId, name, status, ...fields, currencyId],
  );
}

/* --------------------------------------------------------------------- Finance */

async function saveFinance(client: PoolClient, lookups: Lookups, values: Values) {
  const customer = await findParty(lookups, values);

  const termsName = text(values["Payment Terms"]);
  const methodName = text(values["Payment Method"]);
  const groupName = text(values["Customer Posting Group"]);
  const vatName = text(values["VAT Business Group"]);
  const terms = termsName ? await lookups.paymentTerm(termsName, "sales") : null;
  const method = methodName ? await lookups.paymentMethod(methodName, "sales") : null;
  const postingGroup = groupName ? await lookups.postingGroup(groupName) : null;
  const vatGroup = vatName ? await lookups.vatGroup(vatName) : null;

  await client.query(
    `UPDATE parties SET
       payment_terms = COALESCE($2, payment_terms),
       payment_method = COALESCE($3, payment_method),
       credit_limit = COALESCE($4, credit_limit),
       sales_posting_group_id = COALESCE($5::uuid, sales_posting_group_id),
       vat_business_group_id = COALESCE($6::uuid, vat_business_group_id),
       posting_group = COALESCE($6::text, posting_group),
       finance_contact_person = COALESCE($7, finance_contact_person),
       finance_email = COALESCE($8, finance_email),
       finance_phone = COALESCE($9, finance_phone),
       bank_name = COALESCE($10, bank_name),
       bank_account_name = COALESCE($11, bank_account_name),
       bank_sort_code = COALESCE($12, bank_sort_code),
       bank_account_no = COALESCE($13, bank_account_no),
       bank_iban = COALESCE($14, bank_iban),
       bank_swift_bic = COALESCE($15, bank_swift_bic),
       updated_at = NOW()
     WHERE id = $1`,
    [
      customer.id, terms, method, amount(values, "Credit Limit"), postingGroup, vatGroup,
      text(values["Finance Contact"]), email(values, "Finance Email"), text(values["Finance Phone"]),
      text(values["Bank Name"]), text(values["Bank Account Name"]), text(values["Sort Code"]),
      text(values["Account No"]), text(values["IBAN"]), text(values["SWIFT/BIC"]),
    ],
  );
}

/* --------------------------------------------------------------------- run */

/** Saves the whole file, every tab: every row, or none (see shared.ts). */
export function importCustomerRows(
  target: CustomerImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  // General first, then the tabs that point at it; rows keep their order within a tab.
  const ordered = [...rows].sort((a, b) => TABS.indexOf(tabOf(a) ?? "Notes") - TABS.indexOf(tabOf(b) ?? "Notes"));

  return runAllOrNothing(target, ordered, events, (client) => {
    const lookups = new Lookups(client, user.companyId, CUSTOMER);
    /** Previous Code → General row it is on. */
    const seen = new Map<string, number>();
    return {
      save: async (row) => {
        switch (tabOf(row)) {
          case "General":
            await saveGeneral(client, lookups, seen, user, row);
            // Their main address is where invoices and deliveries go.
            return saveMainContactAndAddress(client, lookups, row.values, { "Billing Address": "Yes", "Delivery Address": "Yes" });
          case "Contacts":
            return saveContact(client, lookups, row.values);
          case "Locations":
            return saveLocation(client, lookups, row.values);
          case "Contact Locations":
            return saveContactLocation(client, lookups, row.values);
          case "Finance":
            return saveFinance(client, lookups, row.values);
          default:
            return saveNote(client, lookups, user, row.values);
        }
      },
      // A failed General row may have been remembered as saved; forget it so later rows explain why.
      rowFailed: (row) => {
        const code = tabOf(row) === "General" ? text(row.values["Customer Email"]) : null;
        if (code) lookups.markFailed(code);
      },
    };
  });
}
