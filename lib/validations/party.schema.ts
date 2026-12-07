// lib/validations/party.schema.ts

import { z } from "zod";

// Preprocessor specifically tailored for email formatting rules
const looseEmail = z.preprocess(
  (val) => (val === "" || val === null ? undefined : String(val)),
  z.string().email("Invalid email format").optional(),
);

// Preprocessor to cast string inputs from form fields into numbers safely
const looseNumber = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return 0;
  const parsed = Number(val);
  return isNaN(parsed) ? 0 : parsed;
}, z.number().nonnegative("Credit ceiling bounds cannot be negative").default(0));

// Preprocessor to safely convert empty/null/undefined values to undefined
const looseString = z.preprocess(
  (val) => {
    if (
      val === "" ||
      val === null ||
      val === undefined ||
      val === "undefined" ||
      val === "null"
    ) {
      return undefined;
    }
    return String(val);
  },
  z.string().optional()
);

// Preprocessor specifically for dates
const looseDate = z.preprocess(
  (val) => {
    if (
      val === "" ||
      val === null ||
      val === undefined ||
      val === "undefined" ||
      val === "null"
    ) {
      return undefined;
    }
    return String(val);
  },
  z.string().optional()
);

/**
 * Required text: null/undefined from the database count as empty, so the
 * user sees `message` instead of "expected string, received null".
 */
const requiredText = (message: string) =>
  z.preprocess(
    (val) => (val === null || val === undefined ? "" : String(val)),
    z.string().trim().min(1, message),
  );

/** Text with a default: null/empty from the database falls back to it. */
const textWithDefault = (message: string, fallback: string) =>
  z.preprocess(
    (val) =>
      val === null || val === undefined || val === "" ? undefined : String(val),
    z.string().min(1, message).default(fallback),
  );

const requiredSelect = (message: string) =>
  z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? "" : String(val)),
    z.string().min(1, message)
  );

export const PartyContactSchema = z.object({
  id: looseString,
  party_id: looseString,
  name: requiredText("Contact name is required"),
  job_title: looseString,
  email: looseEmail,
  phone: looseString,
  mobile: looseString,
  notes: looseString,
  is_primary: z.boolean().default(false),
});

export const PartyAddressSchema = z.object({
  id: looseString,
  party_id: looseString,
  label: textWithDefault(
    "Address label required (e.g. Head Office)",
    "Primary Location",
  ),
  address_1: requiredText("Street address location details are required"),
  address_2: looseString,
  city: requiredText("Target city is required"),
  state: looseString,
  postcode: requiredText("Postal code required"),
  country: textWithDefault("Country designation code required", "United Kingdom"),
  phone: looseString,
  email: looseEmail,
  is_primary: z.boolean().default(false),
  is_billing: z.boolean().default(false),
  is_shipping: z.boolean().default(false),
  is_collection: z.boolean().default(false),
});

export const PartySchema = z.object({
  id: looseString,
  company_id: looseString,
  name: requiredText("Legal company identifier name is required"),

  status: z
    .enum(["active", "inactive", "prospect", "suspended"])
    .default("active"),

  is_crm_lead: z.boolean().default(false),
  is_srm_vendor: z.boolean().default(false),
  is_customer: z.boolean().default(false),
  is_supplier: z.boolean().default(false),

  crm_code: looseString,
  srm_code: looseString,
  customer_code: looseString,
  supplier_code: looseString,

  email: looseEmail,
  phone: looseString,
  mobile: looseString,
  website: z.preprocess(
    (val) => (val === "" || val === null ? undefined : String(val)),
    z.string().url("Invalid website URL path structure").optional(),
  ),
  country: z.string().nullable().optional(),
  // country: z.string().min(1, "Country designation code required").default("United Kingdom"),

  credit_limit: looseNumber,
  currency_id: requiredSelect("Currency selection is required"),
  salesperson_id: looseString,
  bucket_id: looseString,

  // Add these rules inside your export const PartySchema = z.object({ ... }) matrix:
  vat_reg_no: looseString,
  segment_id: looseString,
  // segment_id: z.string().min(1, "Segment is required"),
  // segment_id: requiredSelect("Segment is required"),
  territory_id: looseString,
  buying_group_id: looseString,
  credit_rating_id: looseString,
  ownership_type_id: looseString,
  classification_id: looseString,
  territories_id: looseString,
  type_id: looseString,
  status_id: looseString,
  source_of_crm_id: looseString,

  no_of_emp: looseNumber,
  turnover: looseNumber,
  comp_reg_no: looseString,
  date_of_inc: looseDate,
  additional_information: looseString,

  anonymous_supplier: z.boolean().default(false),
  anonymous_customer: z.boolean().default(false),

  assign_person_id: looseString,
  assign_person: looseString,

  sales_posting_group_id: looseString,
  purchase_posting_group_id: looseString,

  // 🟢 Finance Section Details
  finance_contact_person: looseString,
  finance_email: looseEmail,
  finance_phone: looseString,
  finance_fax: looseString,
  finance_alt_contact: looseString,
  finance_alt_email: looseEmail,

  payment_terms: looseString,
  payment_method: looseString,
  company_reg_no: looseString,
  supplier_vat_no: looseString,
  payable_bank: looseString,

  gl_account_receivable: looseString,
  gl_account_payable: looseString,

  gl_account_receivable_code: looseString,
  gl_account_receivable_name: looseString,
  gl_account_payable_code: looseString,
  gl_account_payable_name: looseString,
  
  posting_group: looseString,//looseString.default("UK"),

  finance_charge: looseString,
  has_finance_charge: z.boolean().default(false),
  insurance_charge: looseString,
  has_insurance_charge: z.boolean().default(false),

  exclude_from_aging_report: z.boolean().default(false),

  // 🟢 E-Document Generation Flags
  e_reminder: z.boolean().default(false),
  e_statement: z.boolean().default(false),
  /* Optional notification recipients (up to 5) for E-Invoice, E-Reminder
     and E-Statement. Column names kept from the first version. */
  e_statement_email_1: looseEmail,
  e_statement_email_2: looseEmail,
  e_statement_email_3: looseEmail,
  e_statement_email_4: looseEmail,
  e_statement_email_5: looseEmail,
  e_invoice: z.boolean().default(true),
  e_purchase_order: z.boolean().default(true),
  e_debit_note: z.boolean().default(true),
  e_remittance_advice: z.boolean().default(false),

  // 🟢 Bank Account Details
  bank_account_name: looseString,
  bank_sort_code: looseString,
  bank_account_no: looseString,
  bank_swift_bic: looseString,
  bank_iban: looseString,
  bank_name: looseString,
  bank_address: looseString,
  bank_address_2: looseString,
});
