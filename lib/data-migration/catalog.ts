// lib/data-migration/catalog.ts
// Everything the Data Migration page can import, grouped like the menu people already know.
// Each target has its own Excel template; the order inside a group is the order to import in.

import type { ImportColumn, ImportSheet, MigrationGroup, MigrationCategory, MigrationTarget } from "@/types/import";

const col = (label: string, extra: Omit<ImportColumn, "label"> = {}): ImportColumn => ({ label, ...extra });
const req = (label: string, extra: Omit<ImportColumn, "label" | "required"> = {}): ImportColumn => ({ label, required: true, ...extra });

/** The one tab of a single-sheet template. Files from before templates had tabs use this name too. */
export const DATA_SHEET = "Fill in here";

const target = (key: string, label: string, description: string, fileName: string, columns: ImportColumn[]): MigrationTarget => ({
  key,
  label,
  description,
  template: { fileName, sheets: [{ name: DATA_SHEET, columns, required: true }] },
});

/** A target whose template has several tabs, imported together in tab order. */
const tabbedTarget = (key: string, label: string, description: string, fileName: string, sheets: ImportSheet[], tips: string[]): MigrationTarget => ({
  key,
  label,
  description,
  template: { fileName, sheets, tips },
});

export const PROSPECT_STATUSES = ["New", "Contacted", "Interested", "Qualified", "Proposal", "Negotiation", "Lost"] as const;
export const PROSPECT_PRIORITIES = ["Low", "Medium", "High"] as const;

/** Links a row on the Contacts, Locations and Notes tabs to its prospect. */
const previousCode = req("Previous Code", { maxLength: 100, example: "OLD-1001", hint: "The prospect's Previous Code, exactly as on the General tab." });

/** A tile that is shown but can't import yet. */
const soon = (t: MigrationTarget): MigrationTarget => ({ ...t, comingSoon: true });

/* ------------------------------------------------------------- shared column sets */

/** Supplier and SRM vendors have the same details, so they share one set of templates. */
const vendorTargets = (key: "supplier" | "srm", file: string, noun: string, codeLabel: string, nameLabel: string, codeExample: string, text: { general: string; location: string }) => [
  target(`${key}_general`, "General", text.general, `${file} - General`, [
    req(codeLabel, { maxLength: 50, example: codeExample, hint: `Your own code for them. Importing the same code again updates that ${noun}.` }),
    req(nameLabel, { maxLength: 255, example: "Northern Frames Ltd", hint: `Must be different for every ${noun}.` }),
    col("Status", { example: "Active", hint: "Active, Inactive or Suspended. Empty means Active." }),
    col("Email", { kind: "email", maxLength: 255, example: "sales@northernframes.co.uk" }),
    col("Phone", { maxLength: 50, example: "0161 496 0123" }),
    col("Mobile", { maxLength: 50, example: "07700 900321" }),
    col("Website", { maxLength: 255, example: "https://northernframes.co.uk" }),
    col("VAT Reg No", { maxLength: 100, example: "GB987654321" }),
    col("Company Reg No", { maxLength: 100, example: "07654321" }),
    col("Currency", { example: "GBP", hint: "3-letter currency code. Leave empty for your own currency." }),
    col("Additional Information", { example: "Lead time is usually 3 weeks." }),
  ]),
  target(`${key}_contact`, "Contact", `People at each ${noun}.`, `${file} - Contacts`, [
    req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
    req("Contact Name", { maxLength: 255, example: "Daniel Price", hint: `Importing the same name again for the same ${noun} updates that contact.` }),
    col("Job Title", { maxLength: 150, example: "Sales Manager" }),
    col("Email", { kind: "email", maxLength: 255, example: "daniel@northernframes.co.uk" }),
    col("Phone", { maxLength: 50, example: "0161 496 0124" }),
    col("Mobile", { maxLength: 50, example: "07700 900322" }),
    col("Primary Contact", { kind: "yesno", example: "Yes", hint: `Yes for their main contact. Only one per ${noun}.` }),
    col("Notes", { example: "Handles all our orders." }),
  ]),
  target(`${key}_location`, "Location", text.location, `${file} - Locations`, [
    req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
    req("Location Name", { maxLength: 100, example: "Head Office", hint: "A short name, e.g. Head Office. The same name again updates that address." }),
    req("Address Line 1", { example: "8 Mill Street" }),
    col("Address Line 2", { example: "Unit 2" }),
    req("City", { maxLength: 100, example: "Manchester" }),
    col("County", { maxLength: 100, example: "Greater Manchester" }),
    req("Postcode", { maxLength: 50, example: "M1 2AB" }),
    col("Country", { maxLength: 100, example: "United Kingdom", hint: "Empty means United Kingdom." }),
    col("Phone", { maxLength: 50, example: "0161 496 0000" }),
    col("Email", { kind: "email", maxLength: 255, example: "office@northernframes.co.uk" }),
    col("Main Address", { kind: "yesno", example: "Yes", hint: `Yes for their main address. Only one per ${noun}.` }),
    col("Billing Address", { kind: "yesno", example: "Yes", hint: "Yes if their invoices come from here." }),
    col("Delivery Address", { kind: "yesno", example: "No" }),
    col("Collection Address", { kind: "yesno", example: "Yes", hint: "Yes if you collect goods from here." }),
  ]),
  target(`${key}_contact_location`, "Contact Location Mapping", "Which contact works at which address.", `${file} - Contact Locations`, [
    req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
    req("Contact Name", { example: "Daniel Price", hint: "Exactly as imported in Contact." }),
    req("Location Name", { example: "Head Office", hint: "Exactly as imported in Location." }),
  ]),
  target(`${key}_finance`, "Finance", "Payment terms and bank details.", `${file} - Finance`, [
    req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
    col("Payment Terms", { example: "30Days", hint: "Must match a purchase payment term in Setup › Purchases › Payment Terms." }),
    col("Payment Method", { example: "Bacs", hint: "Must match a purchase payment method in Setup › Purchases › Payment Method." }),
    col("Credit Limit", { kind: "number", example: "10000", hint: `How much credit this ${noun} gives you.` }),
    col("Supplier Posting Group", { example: "UK", hint: "Must match a purchase posting group in Setup › Posting Groups." }),
    col("VAT Business Group", { example: "UK", hint: "Must match a VAT business posting group." }),
    col("Payable Bank", { example: "Revolut GBP", hint: "Which of your bank accounts you pay them from (its account name)." }),
    col("Payable GL Account", { example: "2510", hint: "Ledger account code, e.g. 2510 Trade Payables." }),
    col("Finance Contact", { maxLength: 255, example: "Helen Shaw" }),
    col("Finance Email", { kind: "email", maxLength: 255, example: "accounts@northernframes.co.uk" }),
    col("Finance Phone", { maxLength: 50, example: "0161 496 0199" }),
    col("Bank Name", { maxLength: 255, example: "HSBC", hint: "Their own bank, for paying them." }),
    col("Bank Account Name", { maxLength: 255, example: "Northern Frames Ltd" }),
    col("Sort Code", { maxLength: 50, example: "40-00-00" }),
    col("Account No", { maxLength: 50, example: "12345678" }),
    col("IBAN", { maxLength: 50, example: "GB29NWBK60161331926819" }),
    col("SWIFT/BIC", { maxLength: 50, example: "HBUKGB4B" }),
  ]),
  target(`${key}_notes`, "Notes", `Past notes about each ${noun}.`, `${file} - Notes`, [
    req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
    col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
    col("Title", { maxLength: 255, example: "Price list for 2026", hint: "Empty means Untitled note." }),
    req("Note", { example: "New prices from April. Frames up 4%." }),
  ]),
];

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
    tip: "Import General first. Contacts, locations, finance and notes are matched to a customer by its Customer Code.",
    sections: [
      {
        title: "Customers",
        targets: [
          target("customer_general", "General", "Your customers' names and main details.", "Customer - General", [
            req("Customer Code", { maxLength: 50, example: "CU0001", hint: "Your own code for them. Importing the same code again updates that customer." }),
            req("Customer Name", { maxLength: 255, example: "Hygge Bikes Ltd", hint: "Must be different for every customer." }),
            col("Status", { example: "Active", hint: "Active, Inactive or Suspended. Empty means Active." }),
            col("Email", { kind: "email", maxLength: 255, example: "info@hyggebikes.co.uk" }),
            col("Phone", { maxLength: 50, example: "020 7946 0123" }),
            col("Mobile", { maxLength: 50, example: "07700 900123" }),
            col("Website", { maxLength: 255, example: "https://hyggebikes.co.uk" }),
            col("VAT Reg No", { maxLength: 50, example: "GB123456789" }),
            col("Company Reg No", { maxLength: 100, example: "09876543" }),
            col("Currency", { example: "GBP", hint: "3-letter currency code. Leave empty for your own currency." }),
            col("Salesperson", { example: "EMP0001", hint: "Employee code or full name of who looks after this customer." }),
            col("Additional Information", { example: "Prefers deliveries before 10am." }),
          ]),
          target("customer_contact", "Contact", "People at each customer.", "Customer - Contacts", [
            req("Customer Code", { example: "CU0001", hint: "Must match a code you imported in General." }),
            req("Contact Name", { maxLength: 255, example: "Sarah Whitfield", hint: "Importing the same name again for the same customer updates that contact." }),
            col("Job Title", { maxLength: 150, example: "Purchasing Manager" }),
            col("Email", { kind: "email", maxLength: 255, example: "sarah@hyggebikes.co.uk" }),
            col("Phone", { maxLength: 50, example: "020 7946 0124" }),
            col("Mobile", { maxLength: 50, example: "07700 900124" }),
            col("Primary Contact", { kind: "yesno", example: "Yes", hint: "Yes for their main contact. Only one per customer." }),
            col("Notes", { example: "Best reached in the mornings." }),
          ]),
          target("customer_location", "Location", "Billing and delivery addresses.", "Customer - Locations", [
            req("Customer Code", { example: "CU0001", hint: "Must match a code you imported in General." }),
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
          ]),
          target("customer_contact_location", "Contact Location Mapping", "Which contact works at which address.", "Customer - Contact Locations", [
            req("Customer Code", { example: "CU0001", hint: "Must match a code you imported in General." }),
            req("Contact Name", { example: "Sarah Whitfield", hint: "Exactly as imported in Contact." }),
            req("Location Name", { example: "Head Office", hint: "Exactly as imported in Location." }),
          ]),
          target("customer_finance", "Finance", "Payment terms, credit limit and bank details.", "Customer - Finance", [
            req("Customer Code", { example: "CU0001", hint: "Must match a code you imported in General." }),
            col("Payment Terms", { example: "30Days", hint: "Must match a sales payment term in Setup › Sales › Payment Terms." }),
            col("Payment Method", { example: "Bacs (Bank Transfer)", hint: "Must match a sales payment method in Setup › Sales › Payment Method." }),
            col("Credit Limit", { kind: "number", example: "5000" }),
            col("Customer Posting Group", { example: "UK", hint: "Must match a sales posting group in Setup › Posting Groups." }),
            col("VAT Business Group", { example: "UK", hint: "Must match a VAT business posting group." }),
            col("Finance Contact", { maxLength: 255, example: "Owen Bradley" }),
            col("Finance Email", { kind: "email", maxLength: 255, example: "accounts@hyggebikes.co.uk" }),
            col("Finance Phone", { maxLength: 50, example: "020 7946 0199" }),
            col("Bank Name", { maxLength: 255, example: "Barclays" }),
            col("Bank Account Name", { maxLength: 255, example: "Hygge Bikes Ltd" }),
            col("Sort Code", { maxLength: 50, example: "20-00-00" }),
            col("Account No", { maxLength: 50, example: "12345678" }),
            col("IBAN", { maxLength: 50, example: "GB29NWBK60161331926819" }),
            col("SWIFT/BIC", { maxLength: 50, example: "BARCGB22" }),
          ]),
          target("customer_notes", "Notes", "Past notes about each customer.", "Customer - Notes", [
            req("Customer Code", { example: "CU0001", hint: "Must match a code you imported in General." }),
            col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
            col("Title", { maxLength: 255, example: "Called about spring order", hint: "Empty means General Note." }),
            req("Note", { example: "Wants 20 bikes before April. Call back next week." }),
          ]),
        ],
      },
    ],
  },
  {
    key: "stores",
    title: "Stores",
    icon: "solar:shop-2-linear",
    permissionModule: "dm_stores",
    sections: [
      {
        title: "Stores",
        targets: [
          target("stores_migration", "Stores", "Your shops or online stores.", "Stores", [
            req("Store Code", { example: "ST01" }),
            req("Store Name", { example: "Leeds Showroom" }),
            col("Warehouse Code", { example: "WH01", hint: "The warehouse this store sells from." }),
            col("Email", { kind: "email", example: "leeds@hyggebikes.co.uk" }),
            col("Phone", { example: "0113 496 0000" }),
            col("Active", { kind: "yesno", example: "Yes" }),
          ]),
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
    tip: "Import General first. Contacts, locations, finance and notes are matched to a supplier prospect by its Vendor Code.",
    sections: [
      {
        title: "Supplier prospects",
        targets: [
          ...vendorTargets("srm", "SRM", "supplier prospect", "Vendor Code", "Vendor Name", "SRM0001", {
            general: "Suppliers you are talking to but not buying from yet.",
            location: "Addresses of each supplier prospect.",
          }),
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
    tip: "Import General first. Contacts, locations, finance and notes are matched to a supplier by its Supplier Code.",
    sections: [
      {
        title: "Suppliers",
        targets: [
          ...vendorTargets("supplier", "Supplier", "supplier", "Supplier Code", "Supplier Name", "SU0001", {
            general: "Your suppliers' names and main details.",
            location: "Supplier addresses.",
          }),
        ],
      },
    ],
  },
  {
    key: "warehouses",
    title: "Warehouses",
    icon: "tabler:building-warehouse",
    permissionModule: "dm_warehouses",
    importUrl: "/api/setup/data-migration/warehouses",
    sections: [
      {
        title: "Warehouses",
        targets: [
          target("warehouses", "Warehouses", "Places you keep stock.", "Warehouses", [
            req("Warehouse Code", { maxLength: 50, example: "WRH0005", hint: "Your own code for it. Importing the same code again updates that warehouse." }),
            req("Warehouse Name", { maxLength: 150, example: "Leeds Main Warehouse" }),
            col("Type", { example: "Distribution", hint: "Distribution, Store, Transit or Cold Storage. Empty means Distribution." }),
            col("Status", { example: "Active", hint: "Active or Inactive. Empty means Active." }),
            col("Storage Type", { example: "AMBIENT", hint: "Storage type code or name, e.g. AMBIENT or Cold Storage." }),
            col("Default Warehouse", { kind: "yesno", example: "No", hint: "Yes for your main warehouse. Only one can be." }),
            col("Currency", { example: "GBP", hint: "3-letter currency code for its storage costs." }),
            col("Address Line 1", { example: "Unit 7, Ring Road" }),
            col("Address Line 2", { example: "Holbeck" }),
            col("City", { maxLength: 100, example: "Leeds" }),
            col("County", { maxLength: 100, example: "West Yorkshire" }),
            col("Postcode", { maxLength: 50, example: "LS12 6AA" }),
            col("Country", { maxLength: 100, example: "United Kingdom", hint: "Empty means United Kingdom." }),
            col("Contact Person", { maxLength: 150, example: "Mark Ellis" }),
            col("Job Title", { maxLength: 100, example: "Warehouse Manager" }),
            col("Telephone", { maxLength: 50, example: "0113 496 0101" }),
            col("Direct Line", { maxLength: 50, example: "0113 496 0102" }),
            col("Mobile", { maxLength: 50, example: "07700 900555" }),
            col("Email", { kind: "email", maxLength: 150, example: "warehouse@hyggebikes.co.uk" }),
            col("Fax", { maxLength: 50, example: "" }),
            col("Email Dispatch Notes", { kind: "yesno", example: "Yes", hint: "Yes to email dispatch notes to this warehouse." }),
            col("Unit of Measure", { maxLength: 50, example: "Pcs", hint: "What its storage cost is charged per." }),
            col("Cost Frequency", { maxLength: 50, example: "Weekly" }),
            col("Cost", { kind: "number", example: "0.75" }),
            col("Start Date", { kind: "date", example: "2027-01-01" }),
            col("Comments", { example: "Goods in until 3pm." }),
          ]),
        ],
      },
    ],
  },
  {
    key: "inventory_setup",
    title: "Inventory Setup",
    icon: "solar:settings-minimalistic-linear",
    permissionModule: "dm_inventory_setup",
    importUrl: "/api/setup/data-migration/inventory-setup",
    tip: "Items use these, so import them before your items. Put a parent category on an earlier row than the categories under it.",
    sections: [
      {
        title: "Setup",
        targets: [
          target("uoms", "Unit of Measure", "How you count things: piece, box, kg…", "Units of Measure", [
            req("UoM Code", { maxLength: 20, example: "PC", hint: "Short code. Importing the same code again updates that unit." }),
            req("UoM Name", { maxLength: 100, example: "Piece" }),
            col("Decimal Places", { kind: "number", example: "0", hint: "0 for whole numbers, 2 for things like kg. Empty means 2." }),
            col("Status", { example: "Active", hint: "Active or Inactive. Empty means Active." }),
          ]),
          target("categories", "Categories", "Groups your items belong to.", "Categories", [
            req("Category Code", { maxLength: 50, example: "BK", hint: "Importing the same code again updates that category." }),
            req("Category Name", { maxLength: 255, example: "Bikes" }),
            col("Parent Category", { example: "", hint: "Code or name of the category it sits under. Leave empty for a top-level category." }),
            col("Code Prefix", { maxLength: 20, example: "BK", hint: "Used in item codes when your item code rule includes the category." }),
            col("Description", { example: "All complete bikes." }),
            col("Status", { example: "Active", hint: "Active or Inactive. Empty means Active." }),
          ]),
          target("brands", "Brands", "Makers of your items.", "Brands", [
            req("Brand Code", { maxLength: 50, example: "HY", hint: "Importing the same code again updates that brand." }),
            req("Brand Name", { maxLength: 255, example: "Hygge Bikes" }),
            col("Code Prefix", { maxLength: 20, example: "HY", hint: "Used in item codes when your item code rule includes the brand." }),
            col("Status", { example: "Active", hint: "Active or Inactive. Empty means Active." }),
          ]),
          soon(target("category_brands", "Category Brands Mapping", "Which brands sell in which categories.", "Category Brands", [
            req("Category Code", { example: "BIKES" }),
            req("Brand Code", { example: "HYGGE" }),
          ])),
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
    tip: "Import Item first. Units, prices and warehouses are matched to an item by its Item Code.",
    sections: [
      {
        title: "Item",
        targets: [
          target("items", "Item", "The products you buy and sell.", "Items", [
            req("Item Code", { maxLength: 50, example: "IT0001", hint: "Your own code for it. Importing the same code again updates that item." }),
            req("Item Name", { maxLength: 255, example: "Hygge Soro Blue" }),
            col("Description", { example: "City e-bike, 7 speed" }),
            col("Barcode", { maxLength: 100, example: "5012345678900" }),
            col("Status", { example: "Active", hint: "Active or Inactive. Empty means Active." }),
            req("Base Unit", { example: "PC", hint: "The unit stock is counted in, by code or name. It can't be changed later by import." }),
            col("Category", { example: "Bikes", hint: "Category code or name." }),
            col("Brand", { example: "Hygge Bikes", hint: "Brand code or name." }),
            col("VAT Product Group", { example: "Standard" }),
            col("Inventory Posting Group", { example: "UK Postings" }),
            col("Costing Method", { example: "FIFO", hint: "FIFO, LIFO, Weighted Average or Standard. Empty means FIFO." }),
            col("Standard Sales Price", { kind: "number", example: "649" }),
            col("Minimum Sales Price", { kind: "number", example: "599" }),
            col("Standard Purchase Price", { kind: "number", example: "380" }),
            col("Reorder Qty", { kind: "number", example: "10" }),
            col("Minimum Qty", { kind: "number", example: "5" }),
            col("Maximum Qty", { kind: "number", example: "50" }),
            col("HS Code", { maxLength: 100, example: "8711600010" }),
            col("Weight", { kind: "number", example: "22" }),
            col("Net Weight", { kind: "number", example: "22" }),
            col("Gross Weight", { kind: "number", example: "27" }),
            col("Length", { kind: "number", example: "180" }),
            col("Width", { kind: "number", example: "60" }),
            col("Height", { kind: "number", example: "110" }),
            col("Volume", { kind: "number", example: "1.19" }),
            col("Track Stock", { kind: "yesno", example: "Yes", hint: "Empty means Yes." }),
            col("Allow Negative Stock", { kind: "yesno", example: "No" }),
            col("Serial Numbers", { kind: "yesno", example: "Yes" }),
            col("Batch Numbers", { kind: "yesno", example: "No" }),
            col("Expiry Dates", { kind: "yesno", example: "No" }),
          ]),
          target("item_uoms", "Item Hierarchy of Unit of Measure", "Other units an item comes in, e.g. a pallet of 20.", "Item Units of Measure", [
            req("Item Code", { example: "IT0001", hint: "Must match a code you imported in Item." }),
            req("Unit", { example: "PL", hint: "Unit code or name. Not the item's base unit." }),
            req("Quantity in Base Unit", { kind: "number", example: "20", hint: "How many base units are in one of these." }),
            col("Barcode", { maxLength: 100, example: "5012345678917" }),
            col("Purchase Unit", { kind: "yesno", example: "Yes", hint: "Yes if you buy the item in this unit." }),
            col("Sales Unit", { kind: "yesno", example: "No", hint: "Yes if you sell the item in this unit." }),
            col("Length", { kind: "number", example: "120" }),
            col("Width", { kind: "number", example: "100" }),
            col("Height", { kind: "number", example: "180" }),
            col("Weight", { kind: "number", example: "480" }),
            col("Volume", { kind: "number", example: "2.16" }),
          ]),
          soon(target("item_purchase_costs", "Item Purchase Cost", "What each supplier charges you.", "Item Purchase Costs", [
            req("Item Code", { example: "IT0001" }),
            req("Supplier Code", { example: "SU0001" }),
            req("Unit Cost", { kind: "number", example: "380" }),
            col("Currency", { example: "GBP" }),
            col("Valid From", { kind: "date", example: "2026-01-01" }),
          ])),
          target("item_sales_prices", "Item Sales Price", "Customer price lists and the items on them.", "Item Sales Prices", [
            req("Price List Name", { maxLength: 255, example: "Trade Prices 2027", hint: "Rows with the same customer, name and dates go on one price list." }),
            req("Customer Code", { example: "CU0001" }),
            req("Start Date", { kind: "date", example: "2027-01-01" }),
            req("End Date", { kind: "date", example: "2027-12-31" }),
            col("Currency", { example: "GBP", hint: "Empty means the customer's currency." }),
            col("Offer Method", { example: "Fixed Price", hint: "Fixed Price or one of your sales offer methods. Empty means Fixed Price." }),
            req("Item Code", { example: "IT0001" }),
            col("Unit", { example: "PC", hint: "Empty means the item's sales unit." }),
            col("Standard Price", { kind: "number", example: "649", hint: "Empty means the item's standard sales price." }),
            req("Offered Price", { kind: "number", example: "599" }),
            col("Minimum Order Qty", { kind: "number", example: "1", hint: "Empty means 1." }),
            col("Maximum Order Qty", { kind: "number", example: "100" }),
          ]),
          target("item_warehouses", "Item Warehouse", "Which warehouses stock each item, and what storing it costs.", "Item Warehouses", [
            req("Item Code", { example: "IT0001" }),
            req("Warehouse", { example: "WRH0001", hint: "Warehouse code or name." }),
            col("Location", { example: "Loc 2", hint: "A location inside that warehouse, by code or name. Empty means the whole warehouse." }),
            col("Default", { kind: "yesno", example: "Yes", hint: "Yes for the item's main warehouse. Only one per item." }),
            col("Unit of Measure", { maxLength: 50, example: "Pcs", hint: "Empty means the warehouse's own." }),
            col("Cost Frequency", { maxLength: 50, example: "Weekly", hint: "Empty means the warehouse's own." }),
            col("Currency", { example: "GBP", hint: "Empty means the warehouse's own." }),
            col("Cost", { kind: "number", example: "1.50" }),
            col("Start Date", { kind: "date", example: "2027-01-01", hint: "Empty means today." }),
            col("Comments", { example: "Top racking only." }),
          ]),
          soon(target("item_margins", "Item Marginal Analysis", "Target margins per item.", "Item Margins", [
            req("Item Code", { example: "IT0001" }),
            req("Target Margin %", { kind: "number", example: "35" }),
            col("Minimum Margin %", { kind: "number", example: "20" }),
          ])),
        ],
      },
    ],
  },
  {
    key: "opening_balance",
    title: "Opening Balance",
    icon: "solar:scale-linear",
    permissionModule: "dm_opening_balance",
    tip: "Balances are matched to items, customers and suppliers by their codes.",
    sections: [
      {
        title: "Opening Balance",
        targets: [
          target("ob_stock", "Stock", "How much of each item you hold today.", "Opening Stock", [
            req("Item Code", { example: "IT0001" }),
            req("Warehouse Code", { example: "WH01" }),
            req("Quantity", { kind: "number", example: "25" }),
            req("Unit Cost", { kind: "number", example: "380" }),
            col("Batch / Serial No", { example: "" }),
          ]),
          target("ob_customer", "Customer", "What each customer still owes you.", "Customer Opening Balances", [
            req("Customer Code", { example: "CU0001" }),
            req("Invoice No", { example: "INV-1043" }),
            req("Invoice Date", { kind: "date", example: "2026-11-20" }),
            col("Due Date", { kind: "date", example: "2026-12-20" }),
            req("Amount Owed", { kind: "number", example: "1250.00" }),
            col("Currency", { example: "GBP" }),
          ]),
          target("ob_supplier", "Supplier", "What you still owe each supplier.", "Supplier Opening Balances", [
            req("Supplier Code", { example: "SU0001" }),
            req("Invoice No", { example: "PINV-889" }),
            req("Invoice Date", { kind: "date", example: "2026-11-18" }),
            col("Due Date", { kind: "date", example: "2026-12-18" }),
            req("Amount Owed", { kind: "number", example: "4300.00" }),
            col("Currency", { example: "GBP" }),
          ]),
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
    description: "The products you buy and sell, with their units, prices and costs.",
    groups: ["items"],
  },
  {
    key: "setup",
    title: "Warehouses & Setup",
    icon: "tabler:building-warehouse",
    description: "Where you keep stock, your stores, and how you group and count items.",
    groups: ["warehouses", "stores", "inventory_setup"],
  },
  {
    key: "opening",
    title: "Opening Balances",
    icon: "solar:scale-linear",
    description: "The stock you hold and the money owed to and by you today.",
    groups: ["opening_balance"],
  },
];
