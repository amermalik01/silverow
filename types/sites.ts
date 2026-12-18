// types/sites.ts


export type SiteStatus = 0 | 1;

export type MeterType =
  | "IMPORT"
  | "EXPORT"
  | "IMPORT_EXPORT"
  | "GENERATION"
  | "OTHER";

/** Name from Setup › Energy › BESS Function (older sites may hold a code such as TRADING). */
export type BessFunction = string;

export type PaymentFrequency =
  | "MONTHLY"
  | "QUARTERLY"
  | "ANNUALLY"
  | "CUSTOM";

export type PaymentStatus =
  | "PENDING"
  | "PARTIAL"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

export type ServiceStatus =
  | "SCHEDULED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type ServiceType =
  | "PREVENTIVE"
  | "MAINTENANCE"
  | "REPAIR"
  | "INSPECTION"
  | "OTHER";

export interface SiteMeter {
  id?: string;
  mpan_no: string;
  meter_serial_no: string;
  meter_type: MeterType;
  is_primary: boolean;
}

export interface SiteBessUnit {
  id?: string;
  brand: string;
  model: string;
  serial_no: string;
  capacity_kw: number | null;
  capacity_kwh: number | null;
  allocation_date: string;
  notes: string;
  /** Inventory item allocated to this BESS unit (item button on the row). */
  item_id?: string | null;
  item_code?: string | null;
  item_name?: string | null;
}

export interface SiteServiceRecord {
  id?: string;
  service_type: ServiceType;
  service_date: string;
  next_service_date: string;
  description: string;
  documentation_url: string;
  performed_by: string;
  cost: number | null;
  status: ServiceStatus;
}

/** Posted invoice a payment row is linked to (sales for a customer, purchase for a supplier). */
export type SitePaymentInvoiceType = "SALES" | "PURCHASE";

export interface SitePaymentSchedule {
  id?: string;
  description: string;
  due_date: string;
  amount: number;
  paid_amount: number;
  status: PaymentStatus;
  reference_no: string;
  paid_date: string;
  /** Year the row belongs to (each year's schedule is kept). */
  schedule_year?: number | null;
  /** 1..12 (monthly), 1..4 (quarterly), 1 (annually); null for custom rows. */
  period_no?: number | null;
  invoice_type?: SitePaymentInvoiceType | "" | null;
  invoice_id?: string | null;
  /** sales_order | sales_invoice | purchase_order | purchase_invoice */
  invoice_source?: string | null;
  invoice_no?: string | null;
}

/** Who the site's payment schedule is with. */
export type SitePaymentPartyType = "CUSTOMER" | "SUPPLIER";

export interface SitesFormData {
  id?: string;
  company_id?: string;

  /** Generated (PE0001...). */
  site_no: string;
  /** The client's own site number (optional). */
  client_site_no: string;
  site_name: string;
  site_latitude: number | null;
  site_longitude: number | null;
  lease_site_type: string;
  occupation_basis: string;
  go_live_date: string;
  install_date: string;
  commissioning_date: string;
  /** Changes are kept in energy_site_optimizer_history. */
  optimizer: string;
  gsp_uk: string;
  /** From Setup › Energy › GSP Code. */
  gsp_code: string;
  distributor_network_operator: string;
  segments: string;

  connection_size: number | null;
  connection_size_approved: number | null;
  /** Always "KWH" for energy sites (older records may still carry another unit). */
  connection_size_unit: "KWH" | "KW" | "KVA" | "MW" | "MVA";

  bess_brand: string;
  bess_model: string;
  /** Old combined field, split into bess_brand / bess_model. */
  bess_brand_model: string;
  /** No longer on the form (kept as stored). */
  bess_function_trading: string;
  bess_function: BessFunction;
  ups_enabled: boolean;

  status: SiteStatus;

  service_interval_months: number | null;
  service_start_date: string;
  service_notes: string;

  payment_frequency: PaymentFrequency;
  /** Customer (we receive, sales invoices) or supplier (we pay, purchase invoices). */
  payment_party_type: SitePaymentPartyType | "";
  payment_party_id: string;
  /** Read-only, for display. */
  payment_party_code?: string;
  payment_party_name?: string;
  allow_partial_payments: boolean;
  payment_currency: string;
  contract_amount: number | null;
  payment_notes: string;

  meters: SiteMeter[];
  bess_units: SiteBessUnit[];
  services: SiteServiceRecord[];
  payment_schedules: SitePaymentSchedule[];
}

export interface SitesListRow {
  id: string;
  site_no: string;
  client_site_no?: string | null;
  site_name: string | null;
  gsp_uk: string | null;
  distributor_network_operator: string | null;
  mpan_no: string | null;
  connection_size: number | string | null;
  connection_size_approved: number | string | null;
  bess_brand_model: string | null;
  bess_function_trading: string | null;
  segments: string | null;
  status: number;
  meter_count?: number;
  bess_unit_count?: number;
}

export const createDefaultSite = (): SitesFormData => ({
  site_no: "",
  client_site_no: "",
  site_name: "",
  site_latitude: null,
  site_longitude: null,
  lease_site_type: "",
  occupation_basis: "",
  go_live_date: "",
  install_date: "",
  commissioning_date: "",
  optimizer: "",
  gsp_uk: "",
  gsp_code: "",
  distributor_network_operator: "",
  segments: "",

  connection_size: null,
  connection_size_approved: null,
  connection_size_unit: "KWH",

  bess_brand: "",
  bess_model: "",
  bess_brand_model: "",
  bess_function_trading: "",
  bess_function: "",
  ups_enabled: false,

  status: 1,

  service_interval_months: 6,
  service_start_date: "",
  service_notes: "",

  payment_frequency: "QUARTERLY",
  payment_party_type: "",
  payment_party_id: "",
  payment_party_code: "",
  payment_party_name: "",
  allow_partial_payments: true,
  payment_currency: "GBP",
  contract_amount: null,
  payment_notes: "",

  meters: [],
  bess_units: [],
  services: [],
  payment_schedules: [],
});


/* export type SitesListRow = {
  id: string;
  site_no: string | undefined;
  distributor_network_operator: string | null;
  mpan_no: string | null;
  connection_size: string | null;
  connection_size_approved: string | null;
  bess_brand_model: string | null;
  bess_function_trading: string | null;
  segments?: string | null;
  gsp_uk: string | null;
  status: number;
};

export type SitesFormData = {
  id?: string;
  company_id?: string;
  site_no: string | undefined;
  distributor_network_operator: string | undefined;
  mpan_no: string | undefined;
  connection_size: string | null;
  connection_size_approved: string | null;
  bess_brand_model: string | null;
  bess_function_trading: string | null;
  segments?: string | null;
  gsp_uk: string | null;
  status: number;
}; */
