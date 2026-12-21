
// types/prospect.ts


// types/prospect.ts

import type {
  ProspectActivityType,
  ProspectPriority,
  ProspectSource,
  ProspectStatus,
  ProspectPayload as ValidatedProspectPayload,
  ProspectActivityInput,
} from "@/lib/validations/prospect.schema";

/**
 * PostgreSQL NUMERIC values may be returned as strings by node-postgres.
 */
export type ProspectNumeric = number | string;

// -----------------------------------------------------------------------------
// Prospect contacts
// -----------------------------------------------------------------------------

export type ProspectContact = {
  id?: string;
  company_id?: string;
  prospect_id?: string;
  name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  is_primary: boolean;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
};

// -----------------------------------------------------------------------------
// Prospect addresses
// -----------------------------------------------------------------------------

export type ProspectAddress = {
  id?: string;
  company_id?: string;
  prospect_id?: string;
  label: string;
  address_1: string | null;
  address_2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postcode: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean;
  is_billing: boolean;
  is_shipping: boolean;
  created_at?: string;
  updated_at?: string;
};

// -----------------------------------------------------------------------------
// Prospect
// -----------------------------------------------------------------------------

export type Prospect = {
  id: string;
  company_id: string;
  prospect_no: string;
  company_name: string;
  website: string | null;

  status: ProspectStatus;
  source: ProspectSource | null;
  priority: ProspectPriority;

  assigned_to: string | null;
  assigned_to_name: string | null;

  estimated_deal_value: ProspectNumeric;
  currency_id: string | null;
  currency_code?: string | null;

  /**
   * VAT business posting group used when resolving VAT
   * for prospect offer lines.
   */
  vat_business_group_id: string | null;

  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  reminder_enabled: boolean;

  converted_party_id: string | null;
  converted_at: string | null;
  converted_by: string | null;

  lost_reason: string | null;
  description: string | null;

  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

// -----------------------------------------------------------------------------
// Prospect notes
// -----------------------------------------------------------------------------

export type ProspectNote = {
  id: string;
  company_id: string;
  prospect_id: string;
  author_id: string | null;
  author: string;
  title: string;
  content: string;
  created_at: string;
};

// -----------------------------------------------------------------------------
// Prospect activities
// -----------------------------------------------------------------------------

export type ProspectActivity = {
  id: string;
  company_id: string;
  prospect_id: string;
  activity_type: ProspectActivityType;
  subject: string;
  description: string | null;
  activity_at: string;
  outcome: string | null;
  contact_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
};

// -----------------------------------------------------------------------------
// Prospect status history
// -----------------------------------------------------------------------------

export type ProspectStatusHistory = {
  id: string;
  company_id: string;
  prospect_id: string;
  previous_status: ProspectStatus | null;
  new_status: ProspectStatus;
  changed_by: string | null;
  changed_at: string;
  remarks: string | null;
};

// -----------------------------------------------------------------------------
// Prospect list
// -----------------------------------------------------------------------------

export type ProspectListRecord = {
  id: string;
  prospect_no: string;
  company_name: string;
  website: string | null;

  status: ProspectStatus;
  source: ProspectSource | null;
  priority: ProspectPriority;

  estimated_deal_value: ProspectNumeric;
  currency_id: string | null;
  currency_code: string | null;

  assigned_to: string | null;
  assigned_to_name: string | null;

  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  reminder_enabled: boolean;
  created_at: string;

  primary_contact_name: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  primary_city: string | null;

  activities_count: number;

  /** Most recent activity (listing / dashboard). */
  last_activity_type?: ProspectActivityType | null;
  last_activity_at?: string | null;
};

// -----------------------------------------------------------------------------
// Prospect dashboard
// -----------------------------------------------------------------------------

/** Extra listing filters sent by the dashboard alongside FetchParams. */
export type ProspectListingFilters = {
  status?: ProspectStatus | null;
  priority?: ProspectPriority | null;
  source?: ProspectSource | null;
  /** created_at range, yyyy-MM-dd (inclusive). */
  dateFrom?: string | null;
  dateTo?: string | null;
  /** Only prospects whose next follow-up is before this ISO instant. */
  followUpDueBefore?: string | null;
};

export type ProspectDashboardFollowUp = {
  id: string;
  prospect_no: string;
  company_name: string;
  contact_name: string | null;
  priority: ProspectPriority;
  status: ProspectStatus;
  next_follow_up_at: string;
};

export type ProspectDashboardActivity = {
  id: string;
  prospect_id: string;
  company_name: string;
  activity_type: ProspectActivityType;
  subject: string;
  description: string | null;
  activity_at: string;
  created_by_name: string | null;
};

export type ProspectDashboardData = {
  range: { from: string | null; to: string | null };
  /** Prospects created in the range, per status (converted excluded). */
  current: { total: number; byStatus: Partial<Record<ProspectStatus, number>> };
  /** Same-length period immediately before the range (null for all time). */
  previous: {
    total: number;
    byStatus: Partial<Record<ProspectStatus, number>>;
  } | null;
  followUps: ProspectDashboardFollowUp[];
  recentActivity: ProspectDashboardActivity[];
  /** Extra dashboard widgets (sources, salespeople, top deals, trend, conversion). */
  insights?: ProspectDashboardInsights;
};

export type ProspectDashboardInsights = {
  /** Prospects created in the range (converted included), converted and lost among them. */
  totals: { created: number; converted: number; lost: number; open: number; openValue: number };
  /** Created in the range, by source. */
  bySource: { source: string; total: number; converted: number; value: number }[];
  /** Created in the range, by salesperson. */
  bySalesperson: { name: string; open: number; converted: number; lost: number; value: number }[];
  /** Largest open deals created in the range. */
  topDeals: {
    id: string;
    prospect_no: string | null;
    company_name: string;
    status: ProspectStatus;
    priority: string | null;
    estimated_deal_value: number;
    currency_code: string | null;
    assigned_to_name: string | null;
  }[];
  /** Last six months: prospects created and converted each month. */
  trend: { month: string; created: number; converted: number }[];
};

// -----------------------------------------------------------------------------
// Prospect offer enums
// -----------------------------------------------------------------------------

export type ProspectOfferStatus =
  | "DRAFT"
  | "SENT"
  | "ACCEPTED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED";

export type ProspectOfferDiscountType =
  | "PERCENTAGE"
  | "AMOUNT";

// -----------------------------------------------------------------------------
// Prospect offer line
// -----------------------------------------------------------------------------

export interface ProspectOfferLine {
  id: string;
  offer_id: string;
  company_id: string;
  line_no: number;

  item_id: string | null;
  item_code: string | null;
  item_name: string;
  description: string | null;

  uom_id: string | null;
  uom_code: string | null;
  uom_name: string | null;

  quantity: ProspectNumeric;
  unit_price: ProspectNumeric;

  discount_type: ProspectOfferDiscountType;
  discount_value: ProspectNumeric;
  discount_amount: ProspectNumeric;

  vat_product_group_id: string | null;
  vat_posting_setup_id: string | null;
  sales_vat_account_id: string | null;

  vat_rate: ProspectNumeric;
  line_subtotal: ProspectNumeric;
  vat_amount: ProspectNumeric;
  line_total: ProspectNumeric;

  created_at: string;
  updated_at: string;
}

// -----------------------------------------------------------------------------
// Prospect offer
// -----------------------------------------------------------------------------

export interface ProspectOffer {
  id: string;
  company_id: string;
  prospect_id: string;
  offer_no: string;

  offer_date: string;
  valid_until: string | null;

  status: ProspectOfferStatus;

  currency_id: string;
  exchange_rate: ProspectNumeric;

  subtotal: ProspectNumeric;
  discount_total: ProspectNumeric;
  taxable_amount: ProspectNumeric;
  vat_total: ProspectNumeric;
  grand_total: ProspectNumeric;

  is_primary: boolean;
  notes: string | null;

  /** Joined from currencies for display. */
  currency_code?: string | null;

  /** Set once the offer has been converted to a sales quote. */
  sales_quote_id?: string | null;
  sales_quote_no?: string | null;
  converted_to_quote_at?: string | null;

  lines: ProspectOfferLine[];

  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Defaults returned with the offer list so the UI can start a new offer.
 */
export interface ProspectOfferDefaults {
  currency_id: string | null;
  currency_code: string | null;
  exchange_rate: number;
  vat_business_group_id: string | null;
}

// -----------------------------------------------------------------------------
// Prospect offer input types
// -----------------------------------------------------------------------------
//
// These are input types, not database records.
//
// Item name/code, UOM snapshots, VAT posting setup, VAT account,
// discount amount, line totals and offer totals must be resolved or
// calculated by the server. Do not trust client-submitted totals.
//

export interface ProspectOfferLineInput {
  item_id: string;
  description?: string | null;

  quantity: ProspectNumeric;
  unit_price: ProspectNumeric;

  discount_type: ProspectOfferDiscountType;
  discount_value: ProspectNumeric;

  /** Optional VAT product group override; defaults to the item's group. */
  vat_product_group_id?: string | null;
}

export interface ProspectOfferPayload {
  offer_date: string;
  valid_until?: string | null;

  currency_id: string;
  exchange_rate: ProspectNumeric;

  is_primary?: boolean;
  notes?: string | null;

  /** Posting group selected on the form; defaults to the saved one. */
  vat_business_group_id?: string | null;

  lines: ProspectOfferLineInput[];
}

export interface ProspectOfferStatusPayload {
  status: ProspectOfferStatus;
}

// -----------------------------------------------------------------------------
// Prospect details
// -----------------------------------------------------------------------------

export type ProspectInterestedProduct = {
  id?: string;
  item_id: string | null;
  item_code: string | null;
  item_name: string;
};

export type ProspectDetails = {
  prospect: Prospect;
  contacts: ProspectContact[];
  addresses: ProspectAddress[];
  /** Sales Information "Interested Products" (separate from offers). */
  interested_products?: ProspectInterestedProduct[];
  activities: ProspectActivity[];
  notes: ProspectNote[];
  statusHistory: ProspectStatusHistory[];

  /**
   * Optional until the prospect details API loads offers.
   */
  offers?: ProspectOffer[];
};

// -----------------------------------------------------------------------------
// Prospect tabs
// -----------------------------------------------------------------------------

export type ProspectTab =
  | "general"
  | "contacts"
  | "addresses"
  | "activity"
  | "notes"
  | "offers"
  | "attachments";

// -----------------------------------------------------------------------------
// Existing prospect payloads
// -----------------------------------------------------------------------------

export type ProspectPayload = ValidatedProspectPayload;

export type ProspectActivityPayload = ProspectActivityInput;

export type ProspectStatusChangeOptions = {
  remarks?: string | null;
  lostReason?: string | null;
};

export type ProspectConversionPayload = {
  customerName?: string;
  customerStatus?: "active" | "inactive";
};


/* import type {
  ProspectActivityType,
  ProspectPriority,
  ProspectSource,
  ProspectStatus,
  ProspectPayload as ValidatedProspectPayload,
  ProspectActivityInput,
} from "@/lib/validations/prospect.schema";

export type ProspectContact = {
  id?: string;
  company_id?: string;
  prospect_id?: string;
  name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  is_primary: boolean;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ProspectAddress = {
  id?: string;
  company_id?: string;
  prospect_id?: string;
  label: string;
  address_1: string | null;
  address_2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postcode: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean;
  is_billing: boolean;
  is_shipping: boolean;
  created_at?: string;
  updated_at?: string;
};

export type Prospect = {
  id: string;
  company_id: string;
  prospect_no: string;
  company_name: string;
  website: string | null;
  status: ProspectStatus;
  source: ProspectSource | null;
  priority: ProspectPriority;
  assigned_to: string | null;
  assigned_to_name: string | null;
  estimated_deal_value: number | string;
  currency_id: string | null;
  currency_code?: string | null;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  reminder_enabled: boolean;
  converted_party_id: string | null;
  converted_at: string | null;
  converted_by: string | null;
  lost_reason: string | null;
  description: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type ProspectNote = {
  id: string;
  company_id: string;
  prospect_id: string;
  author_id: string | null;
  author: string;
  title: string;
  content: string;
  created_at: string;
};

export type ProspectActivity = {
  id: string;
  company_id: string;
  prospect_id: string;
  activity_type: ProspectActivityType;
  subject: string;
  description: string | null;
  activity_at: string;
  outcome: string | null;
  contact_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
};

export type ProspectStatusHistory = {
  id: string;
  company_id: string;
  prospect_id: string;
  previous_status: ProspectStatus | null;
  new_status: ProspectStatus;
  changed_by: string | null;
  changed_at: string;
  remarks: string | null;
};

export type ProspectListRecord = {
  id: string;
  prospect_no: string;
  company_name: string;
  website: string | null;
  status: ProspectStatus;
  source: ProspectSource | null;
  priority: ProspectPriority;
  estimated_deal_value: number | string;
  currency_id: string | null;
  currency_code: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  reminder_enabled: boolean;
  created_at: string;

  primary_contact_name: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  primary_city: string | null;
  activities_count: number;
};

export type ProspectDetails = {
  prospect: Prospect;
  contacts: ProspectContact[];
  addresses: ProspectAddress[];
  activities: ProspectActivity[];
  notes: ProspectNote[];
  statusHistory: ProspectStatusHistory[];
};

export type ProspectTab =
  | "general"
  | "contacts"
  | "addresses"
  | "activity"
  | "notes"
  | "attachments";

export type ProspectPayload = ValidatedProspectPayload;

export type ProspectActivityPayload = ProspectActivityInput;

export type ProspectStatusChangeOptions = {
  remarks?: string | null;
  lostReason?: string | null;
};

export type ProspectConversionPayload = {
  customerName?: string;
  customerStatus?: "active" | "inactive";
};

export type ProspectOfferStatus =
  | "DRAFT"
  | "SENT"
  | "ACCEPTED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED";

export type ProspectOfferDiscountType =
  | "PERCENTAGE"
  | "AMOUNT";

export interface ProspectOfferLine {
  id: string;
  offer_id: string;
  company_id: string;
  line_no: number;

  item_id: string | null;
  item_code: string | null;
  item_name: string;
  description: string | null;

  uom_id: string | null;
  uom_code: string | null;
  uom_name: string | null;

  quantity: number;
  unit_price: number;

  discount_type: ProspectOfferDiscountType;
  discount_value: number;
  discount_amount: number;

  vat_product_group_id: string | null;
  vat_posting_setup_id: string | null;
  sales_vat_account_id: string | null;

  vat_rate: number;
  line_subtotal: number;
  vat_amount: number;
  line_total: number;

  created_at: string;
  updated_at: string;
}

export interface ProspectOffer {
  id: string;
  company_id: string;
  prospect_id: string;
  offer_no: string;

  offer_date: string;
  valid_until: string | null;

  status: ProspectOfferStatus;

  currency_id: string;
  exchange_rate: number;

  subtotal: number;
  discount_total: number;
  taxable_amount: number;
  vat_total: number;
  grand_total: number;

  is_primary: boolean;
  notes: string | null;

  lines: ProspectOfferLine[];

  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
} */
