// lib/services/data-migration/customer-import.service.ts
// Data Migration → Customer: saves rows from the General, Contact, Location, Contact Location
// Mapping, Finance and Notes templates into the same records a converted prospect creates
// (parties with is_customer, party_contacts, party_addresses, party_address_contacts, notes).
//
// All-or-nothing (see shared.ts). Importing the same file again is safe:
//   General          – matched on Customer Code, updates that customer
//   Contact          – matched on Customer Code + Contact Name, updates that contact
//   Location         – matched on Customer Code + Location Name, updates that address
//   Contact Location – a link that already exists is left as it is
//   Finance          – updates the customer's finance details
//   Notes            – an identical note on the same day is not added twice
// Empty cells never wipe a value that is already saved.

import type { PoolClient } from "pg";

import { text } from "@/lib/import/values";
import {
  asHtml,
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
  runAllOrNothing,
  website,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const CUSTOMER_IMPORT_TARGETS = [
  "customer_general",
  "customer_contact",
  "customer_location",
  "customer_contact_location",
  "customer_finance",
  "customer_notes",
] as const;
export type CustomerImportTarget = (typeof CUSTOMER_IMPORT_TARGETS)[number];

const STATUSES = ["Active", "Inactive", "Suspended"] as const;

const CUSTOMER: PartyRole = {
  codeLabel: "Customer Code",
  codeColumn: "customer_code",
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

/* --------------------------------------------------------------------- General */

async function saveGeneral(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values): Promise<string> {
  const code = required(values, "Customer Code");
  const name = required(values, "Customer Name");
  const status = oneOf(text(values["Status"]), STATUSES, "Status")?.toLowerCase() ?? null;

  const currencyCode = text(values["Currency"]);
  const currencyId = currencyCode ? await lookups.currency(currencyCode) : null;
  const salespersonValue = text(values["Salesperson"]);
  const salesperson = salespersonValue ? await lookups.employee(salespersonValue, "Salesperson") : null;
  const companyRegNo = text(values["Company Reg No"]);

  const fields = [
    email(values, "Email"),
    text(values["Phone"]),
    text(values["Mobile"]),
    website(values, "Website"),
    text(values["VAT Reg No"]),
    companyRegNo,
    salesperson?.id ?? null,
    salesperson?.label ?? null,
    text(values["Additional Information"]),
  ];

  const existingId = await lookups.party(code);

  await checkNameFree(client, lookups, user.companyId, name, existingId);

  if (!existingId) {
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
      [user.companyId, name, status ?? "active", code, ...fields, currencyId ?? (await lookups.ownCurrency())],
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
       vat_reg_no = COALESCE($9, vat_reg_no),
       comp_reg_no = COALESCE($10, comp_reg_no),
       company_reg_no = COALESCE($10, company_reg_no),
       assign_person_id = COALESCE($11, assign_person_id),
       assign_person = COALESCE($12, assign_person),
       additional_information = COALESCE($13, additional_information),
       currency_id = COALESCE($14, currency_id),
       updated_at = NOW()
     WHERE id = $1 AND company_id = $2`,
    [existingId, user.companyId, name, status, ...fields, currencyId],
  );
  return code;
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

/** Saves the whole file: every row, or none (see shared.ts). */
export function importCustomerRows(
  target: CustomerImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return runAllOrNothing(target, rows, events, (client) => {
    const lookups = new Lookups(client, user.companyId, CUSTOMER);
    const savedCodes: string[] = [];
    return {
      save: async ({ values }) => {
        switch (target) {
          case "customer_general":
            savedCodes.push(await saveGeneral(client, lookups, user, values));
            break;
          case "customer_contact":
            return saveContact(client, lookups, values);
          case "customer_location":
            return saveLocation(client, lookups, values);
          case "customer_contact_location":
            return saveContactLocation(client, lookups, values);
          case "customer_finance":
            return saveFinance(client, lookups, values);
          case "customer_notes":
            return saveNote(client, lookups, user, values);
        }
      },
      // A failed General row may have been remembered as saved; forget it so later rows look it up again.
      rowFailed: (row) => {
        const code = target === "customer_general" ? text(row.values["Customer Code"]) : null;
        if (code) lookups.forget(code);
      },
      finish: () => moveNumberSeriesPast(client, user.companyId, "customer", savedCodes),
    };
  });
}
