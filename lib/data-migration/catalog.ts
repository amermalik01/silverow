// lib/data-migration/catalog.ts
// Everything the Data Migration page can import, grouped like the menu people already know.
// Each target has its own Excel template; the order inside a group is the order to import in.

import type { ImportColumn, MigrationGroup, MigrationCategory, MigrationTarget } from "@/types/import";

const col = (label: string, extra: Omit<ImportColumn, "label"> = {}): ImportColumn => ({ label, ...extra });
const req = (label: string, extra: Omit<ImportColumn, "label" | "required"> = {}): ImportColumn => ({ label, required: true, ...extra });

const target = (key: string, label: string, description: string, fileName: string, columns: ImportColumn[]): MigrationTarget => ({
  key,
  label,
  description,
  template: { fileName, columns },
});

/* ------------------------------------------------------------- shared column sets */

const generalColumns = (codeLabel: string, codeExample: string, extra: ImportColumn[] = []): ImportColumn[] => [
  req(codeLabel, { example: codeExample, hint: "Your own code for them. Must be unique." }),
  req("Name", { example: "Hygge Bikes Ltd" }),
  col("Email", { kind: "email", example: "info@hyggebikes.co.uk" }),
  col("Phone", { example: "020 7946 0123" }),
  col("Mobile", { example: "07700 900123" }),
  col("Website", { example: "https://hyggebikes.co.uk" }),
  col("VAT Reg No", { example: "GB123456789" }),
  col("Company Reg No", { example: "09876543" }),
  col("Currency", { example: "GBP", hint: "3-letter currency code. Leave empty for your own currency." }),
  ...extra,
];

const contactColumns = (codeLabel: string, codeExample: string): ImportColumn[] => [
  req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
  req("Contact Name", { example: "Sarah Whitfield" }),
  col("Job Title", { example: "Purchasing Manager" }),
  col("Email", { kind: "email", example: "sarah@hyggebikes.co.uk" }),
  col("Phone", { example: "020 7946 0124" }),
  col("Mobile", { example: "07700 900124" }),
  col("Primary Contact", { kind: "yesno", example: "Yes", hint: "Yes for their main contact. Only one per company." }),
];

const locationColumns = (codeLabel: string, codeExample: string): ImportColumn[] => [
  req(codeLabel, { example: codeExample, hint: "Must match a code you imported in General." }),
  req("Location Name", { example: "Head Office", hint: "A short name you will recognise, e.g. Head Office or Warehouse." }),
  req("Address Line 1", { example: "12 King Street" }),
  col("Address Line 2", { example: "Unit 4" }),
  req("City", { example: "Leeds" }),
  col("County", { example: "West Yorkshire" }),
  req("Postcode", { example: "LS1 2HL" }),
  col("Country", { example: "GB", hint: "2-letter country code." }),
  col("Billing Address", { kind: "yesno", example: "Yes" }),
  col("Delivery Address", { kind: "yesno", example: "Yes" }),
];

const contactLocationColumns = (codeLabel: string, codeExample: string): ImportColumn[] => [
  req(codeLabel, { example: codeExample }),
  req("Contact Name", { example: "Sarah Whitfield", hint: "Exactly as imported in Contact." }),
  req("Location Name", { example: "Head Office", hint: "Exactly as imported in Location." }),
];

const notesColumns = (codeLabel: string, codeExample: string): ImportColumn[] => [
  req(codeLabel, { example: codeExample }),
  col("Note Date", { kind: "date", example: "2026-03-14", hint: "Year-month-day. Empty means today." }),
  col("Title", { example: "Called about spring order" }),
  req("Note", { example: "Wants 20 bikes before April. Call back next week." }),
];

const financeColumns = (codeLabel: string, codeExample: string): ImportColumn[] => [
  req(codeLabel, { example: codeExample }),
  col("Payment Terms", { example: "30 DAYS", hint: "Must match a payment terms code in Setup." }),
  col("Payment Method", { example: "BANK", hint: "Must match a payment method code in Setup." }),
  col("Credit Limit", { kind: "number", example: "5000" }),
  col("Posting Group", { example: "DOMESTIC", hint: "Must match a posting group in Finance setup." }),
  col("VAT Business Group", { example: "DOMESTIC" }),
  col("Finance Contact", { example: "Owen Bradley" }),
  col("Finance Email", { kind: "email", example: "accounts@hyggebikes.co.uk" }),
  col("Finance Phone", { example: "020 7946 0199" }),
  col("Bank Name", { example: "Barclays" }),
  col("Bank Account Name", { example: "Hygge Bikes Ltd" }),
  col("Sort Code", { example: "20-00-00" }),
  col("Account No", { example: "12345678" }),
  col("IBAN", { example: "GB29NWBK60161331926819" }),
];

/* ------------------------------------------------------------------------ groups */

export const MIGRATION_GROUPS: MigrationGroup[] = [
  {
    key: "crm",
    title: "Prospects (CRM)",
    icon: "solar:users-group-rounded-linear",
    permissionModule: "dm_crm",
    tip: "Contacts, locations and notes are matched to a prospect by its Prospect Code.",
    sections: [
      {
        title: "Prospects",
        targets: [
          target("crm_general", "General", "Prospect companies you are selling to.", "CRM - General",
            generalColumns("Prospect Code", "PT0001", [
              col("Status", { example: "New", hint: "New, Contacted, Interested, Proposal, Negotiation or Lost." }),
              col("Source", { example: "Website" }),
              col("Estimated Deal Value", { kind: "number", example: "12000" }),
            ])),
          target("crm_contact", "Contact", "People you talk to at each prospect.", "CRM - Contacts", contactColumns("Prospect Code", "PT0001")),
          target("crm_location", "Location", "Addresses of each prospect.", "CRM - Locations", locationColumns("Prospect Code", "PT0001")),
          target("crm_contact_location", "Contact Location Mapping", "Which contact works at which address.", "CRM - Contact Locations", contactLocationColumns("Prospect Code", "PT0001")),
          target("crm_notes", "Notes", "Past notes and call history.", "CRM - Notes", notesColumns("Prospect Code", "PT0001")),
        ],
      },
    ],
  },
  {
    key: "customer",
    title: "Customer",
    icon: "solar:user-id-linear",
    permissionModule: "dm_customer",
    tip: "Contacts, locations, finance and notes are matched to a customer by its Customer Code.",
    sections: [
      {
        title: "Customers",
        targets: [
          target("customer_general", "General", "Your customers' names and main details.", "Customer - General", generalColumns("Customer Code", "CU0001")),
          target("customer_contact", "Contact", "People at each customer.", "Customer - Contacts", contactColumns("Customer Code", "CU0001")),
          target("customer_location", "Location", "Billing and delivery addresses.", "Customer - Locations", locationColumns("Customer Code", "CU0001")),
          target("customer_contact_location", "Contact Location Mapping", "Which contact works at which address.", "Customer - Contact Locations", contactLocationColumns("Customer Code", "CU0001")),
          target("customer_finance", "Finance", "Payment terms, credit limit and bank details.", "Customer - Finance", financeColumns("Customer Code", "CU0001")),
          target("customer_notes", "Notes", "Past notes about each customer.", "Customer - Notes", notesColumns("Customer Code", "CU0001")),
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
    tip: "Contacts and locations are matched to a supplier prospect by its Vendor Code.",
    sections: [
      {
        title: "Supplier prospects",
        targets: [
          target("srm_general", "General", "Suppliers you are talking to but not buying from yet.", "SRM - General", generalColumns("Vendor Code", "SRM0001")),
          target("srm_contact", "Contact", "People at each supplier prospect.", "SRM - Contacts", contactColumns("Vendor Code", "SRM0001")),
          target("srm_location", "Location", "Addresses of each supplier prospect.", "SRM - Locations", locationColumns("Vendor Code", "SRM0001")),
        ],
      },
    ],
  },
  {
    key: "supplier",
    title: "Supplier",
    icon: "solar:delivery-linear",
    permissionModule: "dm_supplier",
    tip: "Contacts, locations and finance are matched to a supplier by its Supplier Code.",
    sections: [
      {
        title: "Suppliers",
        targets: [
          target("supplier_general", "General", "Your suppliers' names and main details.", "Supplier - General", generalColumns("Supplier Code", "SU0001")),
          target("supplier_contact", "Contact", "People at each supplier.", "Supplier - Contacts", contactColumns("Supplier Code", "SU0001")),
          target("supplier_location", "Location", "Supplier addresses.", "Supplier - Locations", locationColumns("Supplier Code", "SU0001")),
          target("supplier_contact_location", "Contact Location Mapping", "Which contact works at which address.", "Supplier - Contact Locations", contactLocationColumns("Supplier Code", "SU0001")),
          target("supplier_finance", "Finance", "Payment terms and bank details.", "Supplier - Finance", financeColumns("Supplier Code", "SU0001")),
        ],
      },
    ],
  },
  {
    key: "warehouses",
    title: "Warehouses",
    icon: "tabler:building-warehouse",
    permissionModule: "dm_warehouses",
    sections: [
      {
        title: "Warehouses",
        targets: [
          target("warehouses", "Warehouses", "Places you keep stock.", "Warehouses", [
            req("Warehouse Code", { example: "WH01" }),
            req("Warehouse Name", { example: "Leeds Main Warehouse" }),
            col("Address Line 1", { example: "Unit 7, Ring Road" }),
            col("City", { example: "Leeds" }),
            col("Postcode", { example: "LS12 6AA" }),
            col("Country", { example: "GB" }),
            col("Contact Person", { example: "Mark Ellis" }),
            col("Email", { kind: "email", example: "warehouse@hyggebikes.co.uk" }),
            col("Phone", { example: "0113 496 0101" }),
            col("Default Warehouse", { kind: "yesno", example: "No" }),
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
    tip: "Items use these codes, so they need to be in before the items that use them.",
    sections: [
      {
        title: "Setup",
        targets: [
          target("uoms", "Unit of Measure", "How you count things: piece, box, kg…", "Units of Measure", [
            req("UoM Code", { example: "PCS" }),
            req("UoM Name", { example: "Piece" }),
            col("Decimal Places", { kind: "number", example: "0", hint: "0 for whole numbers, 2 for things like kg." }),
          ]),
          target("categories", "Categories", "Groups your items belong to.", "Categories", [
            req("Category Code", { example: "BIKES" }),
            req("Category Name", { example: "Bikes" }),
            col("Parent Category Code", { example: "", hint: "Leave empty for a top-level category." }),
          ]),
          target("brands", "Brands", "Makers of your items.", "Brands", [
            req("Brand Code", { example: "HYGGE" }),
            req("Brand Name", { example: "Hygge" }),
          ]),
          target("category_brands", "Category Brands Mapping", "Which brands sell in which categories.", "Category Brands", [
            req("Category Code", { example: "BIKES" }),
            req("Brand Code", { example: "HYGGE" }),
          ]),
        ],
      },
    ],
  },
  {
    key: "items",
    title: "Items",
    icon: "solar:box-minimalistic-linear",
    permissionModule: "dm_items",
    tip: "Units, costs, prices and warehouses are matched to an item by its Item Code.",
    sections: [
      {
        title: "Item",
        targets: [
          target("items", "Item", "The products you buy and sell.", "Items", [
            req("Item Code", { example: "IT0001" }),
            req("Item Name", { example: "Hygge Soro Blue" }),
            col("Description", { example: "City e-bike, 7 speed" }),
            col("Barcode", { example: "5012345678900" }),
            req("Base UoM Code", { example: "PCS" }),
            col("Category Code", { example: "BIKES" }),
            col("Brand Code", { example: "HYGGE" }),
            col("VAT Product Group", { example: "STANDARD" }),
            col("Inventory Posting Group", { example: "FINISHED" }),
            col("Sales Price", { kind: "number", example: "649" }),
            col("Purchase Price", { kind: "number", example: "380" }),
          ]),
          target("item_uoms", "Item Hierarchy of Unit of Measure", "Other units an item comes in, e.g. a box of 12.", "Item Units of Measure", [
            req("Item Code", { example: "IT0001" }),
            req("UoM Code", { example: "BOX" }),
            req("Quantity in Base Unit", { kind: "number", example: "12", hint: "How many base units are in one of these." }),
            col("Barcode", { example: "5012345678917" }),
          ]),
          target("item_purchase_costs", "Item Purchase Cost", "What each supplier charges you.", "Item Purchase Costs", [
            req("Item Code", { example: "IT0001" }),
            req("Supplier Code", { example: "SU0001" }),
            req("Unit Cost", { kind: "number", example: "380" }),
            col("Currency", { example: "GBP" }),
            col("Valid From", { kind: "date", example: "2026-01-01" }),
          ]),
          target("item_sales_prices", "Item Sales Price", "Your selling prices, including customer-specific ones.", "Item Sales Prices", [
            req("Item Code", { example: "IT0001" }),
            col("Customer Code", { example: "", hint: "Empty means the price is for everyone." }),
            req("Unit Price", { kind: "number", example: "649" }),
            col("Minimum Quantity", { kind: "number", example: "1" }),
            col("Valid From", { kind: "date", example: "2026-01-01" }),
          ]),
          target("item_warehouses", "Item Warehouse", "Which warehouses stock each item.", "Item Warehouses", [
            req("Item Code", { example: "IT0001" }),
            req("Warehouse Code", { example: "WH01" }),
            col("Default", { kind: "yesno", example: "Yes" }),
          ]),
          target("item_margins", "Item Marginal Analysis", "Target margins per item.", "Item Margins", [
            req("Item Code", { example: "IT0001" }),
            req("Target Margin %", { kind: "number", example: "35" }),
            col("Minimum Margin %", { kind: "number", example: "20" }),
          ]),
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
