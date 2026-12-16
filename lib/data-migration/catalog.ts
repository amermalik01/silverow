// lib/data-migration/catalog.ts
// Everything the Data Migration page can import, grouped like the menu people already know.
// Each target has its own Excel template; the order inside a group is the order to import in.

import type { ImportColumn, ImportSheet, MigrationGroup, MigrationCategory, MigrationTarget } from "@/types/import";

const col = (label: string, extra: Omit<ImportColumn, "label"> = {}): ImportColumn => ({ label, ...extra });
const req = (label: string, extra: Omit<ImportColumn, "label" | "required"> = {}): ImportColumn => ({ label, required: true, ...extra });

/** A target whose template has several tabs, imported together in tab order. */
const tabbedTarget = (key: string, label: string, description: string, fileName: string, sheets: ImportSheet[], tips: string[]): MigrationTarget => ({
  key,
  label,
  description,
  template: { fileName, sheets, tips },
});

export const PROSPECT_STATUSES = ["New", "Contacted", "Interested", "Qualified", "Proposal", "Negotiation", "Lost"] as const;
export const PROSPECT_PRIORITIES = ["Low", "Medium", "High"] as const;
export const CUSTOMER_STATUSES = ["Active", "Inactive", "Suspended"] as const;
export const ITEM_TYPES = ["Inventory", "Service"] as const;

/** Links a row on the other tabs to its prospect on the General tab. */
const linkCode = (noun: string, example: string) =>
  req("Previous Code", { maxLength: 100, example, hint: `The ${noun}'s Previous Code, exactly as on the General tab.` });
const previousCode = linkCode("prospect", "OLD-1001");
const vendorPreviousCode = linkCode("supplier prospect", "OLD-2001");
/** Links a row on the Purchase and Sales tabs to its item. */
const itemName = req("Item Name", { maxLength: 255, example: "Trailblazer 500 E-Bike", hint: "The item's name, exactly as on the General tab." });
/** Links a row on the other supplier tabs to its supplier. */
const supplierEmail = req("Supplier Email", { kind: "email", maxLength: 255, example: "sales@northernframes.co.uk", hint: "The supplier's email, exactly as on the General tab." });
/** Links a row on the other customer tabs to its customer. */
const customerCode = req("Customer Email", { kind: "email", maxLength: 255, example: "info@hyggebikes.co.uk", hint: "The customer's email, exactly as on the General tab." });

/* ------------------------------------------------------------- shared column sets */

interface MainContactExample { name: string; jobTitle: string; email: string; phone: string; mobile: string }
interface MainAddressExample { line1: string; line2: string; city: string; county: string; postcode: string }

/**
 * General-tab columns for a record's main contact and main address, so a simple file needs only
 * the General tab. `more` says where further ones go, e.g. "on the Contacts tab".
 */
const mainContactAndAddress = (noun: string, contact: MainContactExample, address: MainAddressExample, more: { contacts: string; locations: string }) => [
  col("Contact Name", { maxLength: 255, example: contact.name, hint: `The ${noun}'s main contact. Add more people ${more.contacts}.` }),
  col("Contact Job Title", { maxLength: 150, example: contact.jobTitle }),
  col("Contact Email", { kind: "email", maxLength: 255, example: contact.email }),
  col("Contact Phone", { maxLength: 50, example: contact.phone }),
  col("Contact Mobile", { maxLength: 50, example: contact.mobile }),
  col("Location Name", { maxLength: 100, example: "Head Office", hint: `A short name for the ${noun}'s main address. Empty means Head Office. Add more addresses ${more.locations}.` }),
  col("Address Line 1", { example: address.line1, hint: "For the main address, fill in Address Line 1, City and Postcode." }),
  col("Address Line 2", { example: address.line2 }),
  col("City", { maxLength: 100, example: address.city }),
  col("County", { maxLength: 100, example: address.county }),
  col("Postcode", { maxLength: 50, example: address.postcode }),
  col("Country", { maxLength: 100, example: "United Kingdom", hint: "Empty means United Kingdom." }),
];
const ON_TABS = { contacts: "on the Contacts tab", locations: "on the Locations tab" };
const HYGGE_CONTACT: MainContactExample = { name: "Sarah Whitfield", jobTitle: "Purchasing Manager", email: "sarah@hyggebikes.co.uk", phone: "020 7946 0124", mobile: "07700 900124" };
const HYGGE_ADDRESS: MainAddressExample = { line1: "12 King Street", line2: "Unit 4", city: "Leeds", county: "West Yorkshire", postcode: "LS1 2HL" };
const FRAMES_CONTACT: MainContactExample = { name: "Daniel Price", jobTitle: "Sales Manager", email: "daniel@northernframes.co.uk", phone: "0161 496 0124", mobile: "07700 900322" };
const FRAMES_ADDRESS: MainAddressExample = { line1: "8 Mill Street", line2: "Unit 2", city: "Manchester", county: "Greater Manchester", postcode: "M1 2AB" };

/* ------------------------------------------------------------------------ groups */

export const MIGRATION_GROUPS: MigrationGroup[] = [
  {
    key: "crm",
    title: "Prospects (CRM)",
    icon: "solar:users-group-rounded-linear",
    permissionModule: "dm_crm",
    importUrl: "/api/setup/data-migration/prospects",
    tip: "One file with four tabs. Contacts, locations and notes are linked to a prospect by its Previous Code.",
    sections: [
      {
        title: "Prospects",
        targets: [
          tabbedTarget(
            "crm_prospects",
            "Prospects",
            "Prospect companies with their contacts, addresses and notes, all in one file.",
            "Prospects",
            [
              {
                name: "General",
                required: true,
                columns: [
                  req("Previous Code", { maxLength: 100, example: "OLD-1001", hint: "Their code in the system you are moving from. The other tabs use it to find this prospect, and importing it again updates the prospect. Their new prospect number is given automatically." }),
                  req("Company Name", { maxLength: 255, example: "Hygge Bikes Ltd" }),
                  col("Website", { maxLength: 255, example: "https://hyggebikes.co.uk" }),
                  col("Status", { options: PROSPECT_STATUSES, example: "New", hint: "Empty means New." }),
                  col("Lost Reason", { example: "Went with another supplier", hint: "Only when Status is Lost." }),
                  col("Source", { list: "sources", maxLength: 100, example: "Exhibition", hint: "Where they came from, as set up in Setup › Sales › Sources." }),
                  col("Priority", { options: PROSPECT_PRIORITIES, example: "Medium", hint: "Empty means Medium." }),
                  col("Estimated Deal Value", { kind: "number", example: "12000" }),
                  col("Currency", { list: "currencies", example: "GBP", hint: "Leave empty for your own currency." }),
                  col("VAT Business Group", { list: "vat_business_groups", example: "DOMESTIC" }),
                  col("Next Follow-up Date", { kind: "date", example: "2026-04-01" }),
                  col("Description", { example: "Met at the cycle show. Interested in e-bikes." }),
                  ...mainContactAndAddress("prospect", HYGGE_CONTACT, HYGGE_ADDRESS, ON_TABS),
                ],
              },
              {
                name: "Contacts",
                columns: [
                  previousCode,
                  req("Contact Name", { maxLength: 255, example: "Sarah Whitfield", hint: "Importing the same name again for the same prospect updates that contact." }),
                  col("Job Title", { maxLength: 150, example: "Purchasing Manager" }),
                  col("Email", { maxLength: 255, kind: "email", example: "sarah@hyggebikes.co.uk" }),
                  col("Phone", { maxLength: 50, example: "020 7946 0124" }),
                  col("Mobile", { maxLength: 50, example: "07700 900124" }),
                  col("Primary Contact", { kind: "yesno", example: "Yes", hint: "Yes for their main contact. Only one per prospect." }),
                  col("Notes", { example: "Best reached in the mornings." }),
                ],
              },
              {
                name: "Locations",
                columns: [
                  previousCode,
                  req("Location Name", { maxLength: 100, example: "Head Office", hint: "A short name, e.g. Head Office. The same name again updates that address." }),
                  req("Address Line 1", { example: "12 King Street" }),
                  col("Address Line 2", { example: "Unit 4" }),
                  col("City", { maxLength: 100, example: "Leeds" }),
                  col("County", { maxLength: 100, example: "West Yorkshire" }),
                  col("Postcode", { maxLength: 50, example: "LS1 2HL" }),
                  col("Country", { maxLength: 100, example: "United Kingdom" }),
                  col("Phone", { maxLength: 50, example: "0113 496 0000" }),
                  col("Email", { maxLength: 255, kind: "email", example: "office@hyggebikes.co.uk" }),
                  col("Main Address", { kind: "yesno", example: "Yes", hint: "Yes for their main address. Only one per prospect." }),
                  col("Billing Address", { kind: "yesno", example: "Yes" }),
                  col("Delivery Address", { kind: "yesno", example: "Yes" }),
                ],
              },
              {
                name: "Notes",
                columns: [
                  previousCode,
                  col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
                  col("Title", { maxLength: 255, example: "Called about spring order", hint: "Empty means General Note Entry." }),
                  req("Note", { example: "Wants 20 bikes before April. Call back next week." }),
                  col("Written By", { maxLength: 255, example: "James Carter", hint: "Empty means you." }),
                ],
              },
            ],
            [
              "Start with the General tab: one row per prospect, with its Previous Code (its code in the system you are moving from).",
              "Their main contact and address can go on the General row. Use the other tabs only for extra contacts, addresses and notes.",
              "On the Contacts, Locations and Notes tabs, put the same Previous Code on each row to link it to its prospect.",
              "You don't fill in prospect numbers: new prospects get the next one (e.g. PT0018) automatically.",
            ],
          ),
        ],
      },
    ],
  },
  {
    key: "customer",
    title: "Customer",
    icon: "solar:user-id-linear",
    permissionModule: "dm_customer",
    importUrl: "/api/setup/data-migration/customers",
    tip: "One file with six tabs. Contacts, locations, finance and notes are linked to a customer by its email.",
    sections: [
      {
        title: "Customers",
        targets: [
          tabbedTarget(
            "customers",
            "Customers",
            "Customers with their contacts, addresses, finance details and notes, all in one file.",
            "Customers",
            [
              {
                name: "General",
                required: true,
                columns: [
                  req("Customer Email", { kind: "email", maxLength: 255, example: "info@hyggebikes.co.uk", hint: "Their main email. Each customer needs its own. The other tabs use it to find this customer, and importing it again updates the customer. Their customer number is given automatically." }),
                  req("Customer Name", { maxLength: 255, example: "Hygge Bikes Ltd", hint: "Must be different for every customer." }),
                  col("Status", { options: CUSTOMER_STATUSES, example: "Active", hint: "Empty means Active." }),
                  col("Phone", { maxLength: 50, example: "020 7946 0123" }),
                  col("Mobile", { maxLength: 50, example: "07700 900123" }),
                  col("Website", { maxLength: 255, example: "https://hyggebikes.co.uk" }),
                  col("VAT Reg No", { maxLength: 50, example: "GB123456789" }),
                  col("Company Reg No", { maxLength: 100, example: "09876543" }),
                  col("Currency", { list: "currencies", example: "GBP", hint: "Leave empty for your own currency." }),
                  col("Salesperson", { list: "employees", example: "Amer Mushtaq", hint: "The employee who looks after this customer." }),
                  col("Additional Information", { example: "Prefers deliveries before 10am." }),
                  ...mainContactAndAddress("customer", HYGGE_CONTACT, HYGGE_ADDRESS, ON_TABS),
                ],
              },
              {
                name: "Contacts",
                columns: [
                  customerCode,
                  req("Contact Name", { maxLength: 255, example: "Sarah Whitfield", hint: "Importing the same name again for the same customer updates that contact." }),
                  col("Job Title", { maxLength: 150, example: "Purchasing Manager" }),
                  col("Email", { kind: "email", maxLength: 255, example: "sarah@hyggebikes.co.uk" }),
                  col("Phone", { maxLength: 50, example: "020 7946 0124" }),
                  col("Mobile", { maxLength: 50, example: "07700 900124" }),
                  col("Primary Contact", { kind: "yesno", example: "Yes", hint: "Yes for their main contact. Only one per customer." }),
                  col("Notes", { example: "Best reached in the mornings." }),
                ],
              },
              {
                name: "Locations",
                columns: [
                  customerCode,
                  req("Location Name", { maxLength: 100, example: "Head Office", hint: "A short name, e.g. Head Office. The same name again updates that address." }),
                  req("Address Line 1", { example: "12 King Street" }),
                  col("Address Line 2", { example: "Unit 4" }),
                  req("City", { maxLength: 100, example: "Leeds" }),
                  col("County", { maxLength: 100, example: "West Yorkshire" }),
                  req("Postcode", { maxLength: 50, example: "LS1 2HL" }),
                  col("Country", { maxLength: 100, example: "United Kingdom", hint: "Empty means United Kingdom." }),
                  col("Phone", { maxLength: 50, example: "0113 496 0000" }),
                  col("Email", { kind: "email", maxLength: 255, example: "office@hyggebikes.co.uk" }),
                  col("Main Address", { kind: "yesno", example: "Yes", hint: "Yes for their main address. Only one per customer." }),
                  col("Billing Address", { kind: "yesno", example: "Yes" }),
                  col("Delivery Address", { kind: "yesno", example: "Yes" }),
                  col("Collection Address", { kind: "yesno", example: "No", hint: "Yes if goods are collected from here." }),
                ],
              },
              {
                name: "Contact Locations",
                columns: [
                  customerCode,
                  req("Contact Name", { example: "Sarah Whitfield", hint: "Exactly as on the Contacts tab." }),
                  req("Location Name", { example: "Head Office", hint: "Exactly as on the Locations tab." }),
                ],
              },
              {
                name: "Finance",
                columns: [
                  customerCode,
                  col("Payment Terms", { list: "sales_payment_terms", example: "30Days", hint: "As set up in Setup › Sales › Payment Terms." }),
                  col("Payment Method", { list: "sales_payment_methods", example: "Bacs (Bank Transfer)", hint: "As set up in Setup › Sales › Payment Method." }),
                  col("Credit Limit", { kind: "number", example: "5000" }),
                  col("Customer Posting Group", { list: "sales_posting_groups", example: "UK", hint: "As set up in Setup › Posting Groups." }),
                  col("VAT Business Group", { list: "vat_business_groups", example: "UK" }),
                  col("Finance Contact", { maxLength: 255, example: "Owen Bradley" }),
                  col("Finance Email", { kind: "email", maxLength: 255, example: "accounts@hyggebikes.co.uk" }),
                  col("Finance Phone", { maxLength: 50, example: "020 7946 0199" }),
                  col("Bank Name", { maxLength: 255, example: "Barclays" }),
                  col("Bank Account Name", { maxLength: 255, example: "Hygge Bikes Ltd" }),
                  col("Sort Code", { maxLength: 50, example: "20-00-00" }),
                  col("Account No", { maxLength: 50, example: "12345678" }),
                  col("IBAN", { maxLength: 50, example: "GB29NWBK60161331926819" }),
                  col("SWIFT/BIC", { maxLength: 50, example: "BARCGB22" }),
                ],
              },
              {
                name: "Notes",
                columns: [
                  customerCode,
                  col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
                  col("Title", { maxLength: 255, example: "Called about spring order", hint: "Empty means General Note." }),
                  req("Note", { example: "Wants 20 bikes before April. Call back next week." }),
                ],
              },
            ],
            [
              "Start with the General tab: one row per customer, each with its own Customer Email.",
              "Their main contact and address can go on the General row. Use the other tabs only for extra contacts, addresses, finance details and notes.",
              "On the other tabs, put the same Customer Email on each row to link it to its customer.",
              "Contact Locations links a contact to an address by their names on the Contacts and Locations tabs.",
              "You don't fill in customer numbers: new customers get the next one (e.g. CU0021) automatically.",
            ],
          ),
        ],
      },
    ],
  },
  {
    key: "srm",
    title: "Supplier Prospects (SRM)",
    icon: "solar:hand-shake-linear",
    permissionModule: "dm_srm",
    importUrl: "/api/setup/data-migration/srm",
    tip: "One file with four tabs. Contacts, locations and notes are linked to a supplier prospect by its Previous Code.",
    sections: [
      {
        title: "Supplier prospects",
        targets: [
          tabbedTarget(
            "srm",
            "Supplier Prospects",
            "Suppliers you are talking to but not buying from yet, with their contacts, addresses and notes, all in one file.",
            "Supplier Prospects",
            [
              {
                name: "General",
                required: true,
                columns: [
                  req("Previous Code", { maxLength: 100, example: "OLD-2001", hint: "Their code in the system you are moving from. The other tabs use it to find this supplier prospect, and importing it again updates them. Their new SRM number is given automatically." }),
                  req("Vendor Name", { maxLength: 255, example: "Pennine Frame Works Ltd", hint: "Must be different for every supplier prospect." }),
                  col("Status", { options: CUSTOMER_STATUSES, example: "Active", hint: "Empty means Active." }),
                  col("Email", { kind: "email", maxLength: 255, example: "sales@northernframes.co.uk" }),
                  col("Phone", { maxLength: 50, example: "0161 496 0123" }),
                  col("Mobile", { maxLength: 50, example: "07700 900321" }),
                  col("Website", { maxLength: 255, example: "https://northernframes.co.uk" }),
                  col("VAT Reg No", { maxLength: 100, example: "GB987654321" }),
                  col("Company Reg No", { maxLength: 100, example: "07654321" }),
                  col("Currency", { list: "currencies", example: "GBP", hint: "Leave empty for your own currency." }),
                  col("Additional Information", { example: "Lead time is usually 3 weeks." }),
                  ...mainContactAndAddress("supplier prospect", FRAMES_CONTACT, FRAMES_ADDRESS, ON_TABS),
                ],
              },
              {
                name: "Contacts",
                columns: [
                  vendorPreviousCode,
                  req("Contact Name", { maxLength: 255, example: "Daniel Price", hint: "Importing the same name again for the same supplier prospect updates that contact." }),
                  col("Job Title", { maxLength: 150, example: "Sales Manager" }),
                  col("Email", { kind: "email", maxLength: 255, example: "daniel@northernframes.co.uk" }),
                  col("Phone", { maxLength: 50, example: "0161 496 0124" }),
                  col("Mobile", { maxLength: 50, example: "07700 900322" }),
                  col("Primary Contact", { kind: "yesno", example: "Yes", hint: "Yes for their main contact. Only one per supplier prospect." }),
                  col("Notes", { example: "Handles all our orders." }),
                ],
              },
              {
                name: "Locations",
                columns: [
                  vendorPreviousCode,
                  req("Location Name", { maxLength: 100, example: "Head Office", hint: "A short name, e.g. Head Office. The same name again updates that address." }),
                  req("Address Line 1", { example: "8 Mill Street" }),
                  col("Address Line 2", { example: "Unit 2" }),
                  req("City", { maxLength: 100, example: "Manchester" }),
                  col("County", { maxLength: 100, example: "Greater Manchester" }),
                  req("Postcode", { maxLength: 50, example: "M1 2AB" }),
                  col("Country", { maxLength: 100, example: "United Kingdom", hint: "Empty means United Kingdom." }),
                  col("Phone", { maxLength: 50, example: "0161 496 0000" }),
                  col("Email", { kind: "email", maxLength: 255, example: "office@northernframes.co.uk" }),
                  col("Main Address", { kind: "yesno", example: "Yes", hint: "Yes for their main address. Only one per supplier prospect." }),
                  col("Billing Address", { kind: "yesno", example: "Yes", hint: "Yes if their invoices come from here." }),
                  col("Delivery Address", { kind: "yesno", example: "No" }),
                  col("Collection Address", { kind: "yesno", example: "Yes", hint: "Yes if you collect goods from here." }),
                ],
              },
              {
                name: "Notes",
                columns: [
                  vendorPreviousCode,
                  col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
                  col("Title", { maxLength: 255, example: "Price list for 2026", hint: "Empty means Untitled note." }),
                  req("Note", { example: "New prices from April. Frames up 4%." }),
                ],
              },
            ],
            [
              "Start with the General tab: one row per supplier prospect, with its Previous Code (its code in the system you are moving from).",
              "Their main contact and address can go on the General row. Use the other tabs only for extra contacts, addresses and notes.",
              "On the Contacts, Locations and Notes tabs, put the same Previous Code on each row to link it to its supplier prospect.",
              "You don't fill in SRM numbers: new supplier prospects get the next one (e.g. SRM0004) automatically.",
            ],
          ),
        ],
      },
    ],
  },
  {
    key: "supplier",
    title: "Supplier",
    icon: "solar:delivery-linear",
    permissionModule: "dm_supplier",
    importUrl: "/api/setup/data-migration/suppliers",
    tip: "One file with a tab for each part. Rows on the other tabs are linked to a supplier by its Supplier Email.",
    sections: [
      {
        title: "Suppliers",
        targets: [
          tabbedTarget(
            "suppliers",
            "Suppliers",
            "Suppliers with their contacts, addresses, finance details and notes, all in one file.",
            "Suppliers",
            [
              {
                name: "General",
                required: true,
                columns: [
                  req("Supplier Email", { kind: "email", maxLength: 255, example: "sales@northernframes.co.uk", hint: "Their main email. Each supplier needs its own. The other tabs use it to find this supplier, and importing it again updates the supplier. Their supplier number is given automatically." }),
                  req("Supplier Name", { maxLength: 255, example: "Northern Frames Ltd", hint: "Must be different for every supplier." }),
                  col("Status", { options: CUSTOMER_STATUSES, example: "Active", hint: "Empty means Active." }),
                  col("Phone", { maxLength: 50, example: "0161 496 0123" }),
                  col("Mobile", { maxLength: 50, example: "07700 900321" }),
                  col("Website", { maxLength: 255, example: "https://northernframes.co.uk" }),
                  col("VAT Reg No", { maxLength: 100, example: "GB987654321" }),
                  col("Company Reg No", { maxLength: 100, example: "07654321" }),
                  col("Currency", { list: "currencies", example: "GBP", hint: "Leave empty for your own currency." }),
                  col("Additional Information", { example: "Lead time is usually 3 weeks." }),
                  ...mainContactAndAddress("supplier", FRAMES_CONTACT, FRAMES_ADDRESS, ON_TABS),
                ],
              },
              {
                name: "Contacts",
                columns: [
                  supplierEmail,
                  req("Contact Name", { maxLength: 255, example: "Daniel Price", hint: "Importing the same name again for the same supplier updates that contact." }),
                  col("Job Title", { maxLength: 150, example: "Sales Manager" }),
                  col("Email", { kind: "email", maxLength: 255, example: "daniel@northernframes.co.uk" }),
                  col("Phone", { maxLength: 50, example: "0161 496 0124" }),
                  col("Mobile", { maxLength: 50, example: "07700 900322" }),
                  col("Primary Contact", { kind: "yesno", example: "Yes", hint: "Yes for their main contact. Only one per supplier." }),
                  col("Notes", { example: "Handles all our orders." }),
                ],
              },
              {
                name: "Locations",
                columns: [
                  supplierEmail,
                  req("Location Name", { maxLength: 100, example: "Head Office", hint: "A short name, e.g. Head Office. The same name again updates that address." }),
                  req("Address Line 1", { example: "8 Mill Street" }),
                  col("Address Line 2", { example: "Unit 2" }),
                  req("City", { maxLength: 100, example: "Manchester" }),
                  col("County", { maxLength: 100, example: "Greater Manchester" }),
                  req("Postcode", { maxLength: 50, example: "M1 2AB" }),
                  col("Country", { maxLength: 100, example: "United Kingdom", hint: "Empty means United Kingdom." }),
                  col("Phone", { maxLength: 50, example: "0161 496 0000" }),
                  col("Email", { kind: "email", maxLength: 255, example: "office@northernframes.co.uk" }),
                  col("Main Address", { kind: "yesno", example: "Yes", hint: "Yes for their main address. Only one per supplier." }),
                  col("Billing Address", { kind: "yesno", example: "Yes", hint: "Yes if their invoices come from here." }),
                  col("Delivery Address", { kind: "yesno", example: "No" }),
                  col("Collection Address", { kind: "yesno", example: "Yes", hint: "Yes if you collect goods from here." }),
                ],
              },
              {
                name: "Contact Locations",
                columns: [
                  supplierEmail,
                  req("Contact Name", { example: "Daniel Price", hint: "Exactly as on the Contacts tab." }),
                  req("Location Name", { example: "Head Office", hint: "Exactly as on the Locations tab." }),
                ],
              },
              {
                name: "Finance",
                columns: [
                  supplierEmail,
                  col("Payment Terms", { list: "purchase_payment_terms", example: "30Days", hint: "As set up in Setup › Purchases › Payment Terms." }),
                  col("Payment Method", { list: "purchase_payment_methods", example: "Bacs", hint: "As set up in Setup › Purchases › Payment Method." }),
                  col("Credit Limit", { kind: "number", example: "10000", hint: "How much credit this supplier gives you." }),
                  col("Supplier Posting Group", { list: "purchase_posting_groups", example: "UK", hint: "As set up in Setup › Posting Groups." }),
                  col("VAT Business Group", { list: "vat_business_groups", example: "UK" }),
                  col("Payable Bank", { list: "bank_accounts", example: "Revolut GBP", hint: "Which of your bank accounts you pay them from." }),
                  col("Payable GL Account", { list: "gl_posting_accounts", example: "2510 - Trade Payables", hint: "The ledger account. Just the code, e.g. 2510, works too." }),
                  col("Finance Contact", { maxLength: 255, example: "Helen Shaw" }),
                  col("Finance Email", { kind: "email", maxLength: 255, example: "accounts@northernframes.co.uk" }),
                  col("Finance Phone", { maxLength: 50, example: "0161 496 0199" }),
                  col("Bank Name", { maxLength: 255, example: "HSBC", hint: "Their own bank, for paying them." }),
                  col("Bank Account Name", { maxLength: 255, example: "Northern Frames Ltd" }),
                  col("Sort Code", { maxLength: 50, example: "40-00-00" }),
                  col("Account No", { maxLength: 50, example: "12345678" }),
                  col("IBAN", { maxLength: 50, example: "GB29NWBK60161331926819" }),
                  col("SWIFT/BIC", { maxLength: 50, example: "HBUKGB4B" }),
                ],
              },
              {
                name: "Notes",
                columns: [
                  supplierEmail,
                  col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
                  col("Title", { maxLength: 255, example: "Price list for 2026", hint: "Empty means Untitled note." }),
                  req("Note", { example: "New prices from April. Frames up 4%." }),
                ],
              },
            ],
            [
              "Start with the General tab: one row per supplier, each with its own Supplier Email.",
              "Their main contact and address can go on the General row. Use the other tabs only for extra contacts, addresses, finance details and notes.",
              "On the other tabs, put the same Supplier Email on each row to link it to its supplier.",
              "Contact Locations links a contact to an address by their names on the Contacts and Locations tabs.",
              "You don't fill in supplier numbers: new suppliers get the next one (e.g. SU0007) automatically.",
            ],
          ),
        ],
      },
    ],
  },
  {
    key: "items",
    title: "Items",
    icon: "solar:box-minimalistic-linear",
    permissionModule: "dm_items",
    importUrl: "/api/setup/data-migration/items",
    tip: "One file with the item form's three tabs. Purchase and Sales rows are linked to an item by its Item Name.",
    sections: [
      {
        title: "Items",
        targets: [
          tabbedTarget(
            "items",
            "Items",
            "The products you buy and sell, with their purchase and sales details, all in one file.",
            "Items",
            [
              {
                name: "General",
                required: true,
                columns: [
                  col("Item Code", { maxLength: 50, hint: "Leave empty to get the next number (e.g. IT0018), like ticking Auto on the item form. Or type your own; each code can be used once. Importing the same code again updates that item." }),
                  req("Item Name", { maxLength: 255, example: "Trailblazer 500 E-Bike", hint: "Each item needs its own name. The Purchase and Sales tabs use it to find this item." }),
                  col("Category", { list: "item_categories", example: "Bikes" }),
                  col("Brand", { list: "item_brands", example: "Hygge Bikes" }),
                  col("Item Type", { options: ITEM_TYPES, example: "Inventory", hint: "Empty means Inventory." }),
                  col("VAT Rate", { list: "vat_product_groups", example: "Standard" }),
                  req("Base UOM", { list: "uoms", example: "Piece", hint: "The unit stock is counted in. It can't be changed later by import." }),
                  col("Reorder Point", { kind: "number", example: "10" }),
                  col("Net Weight", { kind: "number", example: "22", hint: "In kg." }),
                  col("Gross Weight", { kind: "number", example: "27", hint: "In kg." }),
                  col("Height", { kind: "number", example: "110", hint: "In cm." }),
                  col("Width", { kind: "number", example: "60", hint: "In cm." }),
                  col("Length", { kind: "number", example: "180", hint: "In cm." }),
                ],
              },
              {
                name: "Purchase",
                columns: [
                  itemName,
                  col("Purchase UOM", { list: "uoms", example: "Piece", hint: "Empty means the Base UOM." }),
                  col("Purchase Price", { kind: "number", example: "380" }),
                ],
              },
              {
                name: "Sales",
                columns: [
                  itemName,
                  col("Sales UOM", { list: "uoms", example: "Piece", hint: "Empty means the Base UOM." }),
                  col("Standard Price", { kind: "number", example: "649" }),
                  col("Min. Sales Price", { kind: "number", example: "599", hint: "Can't be above the Standard Price." }),
                ],
              },
            ],
            [
              "Start with the General tab: one row per item, each with its own Item Name.",
              "Leave Item Code empty and the item gets the next number (e.g. IT0018) automatically, or type your own code.",
              "On the Purchase and Sales tabs, put the same Item Name on each row to link it to its item.",
              "Costing method and standard cost are set company-wide, so they aren't in this file.",
            ],
          ),
        ],
      },
    ],
  },
];

/** Tabs on the page. Each one can be imported on its own, in any order. */
export const MIGRATION_CATEGORIES: MigrationCategory[] = [
  {
    key: "customers",
    title: "Customers",
    icon: "solar:user-id-linear",
    description: "The people you sell to, and the prospects you are still talking to.",
    groups: ["customer", "crm"],
  },
  {
    key: "suppliers",
    title: "Suppliers",
    icon: "solar:delivery-linear",
    description: "The companies you buy from, and the ones you are still talking to.",
    groups: ["supplier", "srm"],
  },
  {
    key: "items",
    title: "Items",
    icon: "solar:box-minimalistic-linear",
    description: "The products you buy and sell, with their purchase and sales prices.",
    groups: ["items"],
  },
];
