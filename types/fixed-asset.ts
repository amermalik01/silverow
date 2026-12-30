// types/fixed-asset.ts
// Fixed Assets: shared types for services, API routes and screens.

export type FaDepreciationMethod = "STRAIGHT_LINE" | "REDUCING_BALANCE" | "NONE";
export type FaAssetStatus = "ACTIVE" | "FULLY_DEPRECIATED" | "DISPOSED" | "INACTIVE";
export type FaListType = "locations" | "departments";
export type FaDisposalType = "SALE" | "SCRAP" | "WRITE_OFF" | "DONATION" | "TRADE_IN";
export type FaDisposalStatus = "DRAFT" | "POSTED" | "CANCELLED";
export type FaRunStatus = "DRAFT" | "POSTED";

export const FA_METHOD_LABELS: Record<FaDepreciationMethod, string> = {
  STRAIGHT_LINE: "Straight Line",
  REDUCING_BALANCE: "Reducing Balance",
  NONE: "Not depreciated",
};

export const FA_STATUS_LABELS: Record<FaAssetStatus, string> = {
  ACTIVE: "Active",
  FULLY_DEPRECIATED: "Fully Depreciated",
  DISPOSED: "Disposed",
  INACTIVE: "Inactive",
};

export type FaRevaluationMethod = "FAIR_VALUE" | "MARKET_VALUE" | "INDEXATION" | "PROFESSIONAL_VALUATION";

export const FA_REVALUATION_METHOD_LABELS: Record<FaRevaluationMethod, string> = {
  FAIR_VALUE: "Fair Value",
  MARKET_VALUE: "Market Value",
  INDEXATION: "Indexation (%)",
  PROFESSIONAL_VALUATION: "Professional Valuation",
};

/** One asset on a revaluation. Book value is today's for drafts and frozen when posted. */
export type FaRevaluationLine = {
  id: string;
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string | null;
  category_icon: string | null;
  asset_status: FaAssetStatus;
  last_depreciation_date: string | null;
  book_value: number;
  revalued_value: number;
  change_amount: number;
  change_percent: number;
  to_surplus: number;
  from_surplus: number;
  to_pl: number;
  pl_reversed: number;
  months_remaining: number | null;
};

export type FaRevaluation = {
  id: string;
  revaluation_no: string;
  revaluation_date: string;
  method: FaRevaluationMethod;
  surplus_account_id: string | null;
  surplus_account_label: string | null;
  pl_account_id: string | null;
  pl_account_label: string | null;
  remarks: string | null;
  status: "DRAFT" | "POSTED";
  asset_count: number;
  total_book_value: number;
  total_revalued_value: number;
  total_change: number;
  journal_entry_id: string | null;
  journal_entry_no: string | null;
  created_by_name: string | null;
  posted_at: string | null;
  created_at: string;
  lines?: FaRevaluationLine[];
};

/** What posting would do for each line (G/L split under IAS 16). */
export type FaRevaluationPreviewLine = {
  asset_id: string;
  book_value: number;
  revalued_value: number;
  change_amount: number;
  to_surplus: number;
  from_surplus: number;
  to_pl: number;
  pl_reversed: number;
  reserve_before: number;
  months_remaining: number | null;
};

export const FA_DISPOSAL_TYPE_LABELS: Record<FaDisposalType, string> = {
  SALE: "Sale",
  SCRAP: "Scrap",
  WRITE_OFF: "Write-off",
  DONATION: "Donation",
  TRADE_IN: "Trade-in",
};

/* ---------------------------------------------------------------- setup */

export type FaListItem = { id: string; list_type: FaListType; code: string | null; name: string; is_active: boolean };

/** Setup › Fixed Assets › Settings. */
export type FaSettings = {
  /** PURCHASE_MONTH: a full month's depreciation in the month bought · NEXT_MONTH: starts the month after. */
  first_depreciation_month: "PURCHASE_MONTH" | "NEXT_MONTH";
};

export type FaCategory = {
  id: string;
  code: string | null;
  name: string;
  icon: string | null;
  default_method: FaDepreciationMethod;
  default_useful_life_years: number;
  default_residual_percent: number;
  default_reducing_rate: number | null;
  asset_account_id: string | null;
  accum_depr_account_id: string | null;
  depr_expense_account_id: string | null;
  disposal_gain_account_id: string | null;
  disposal_loss_account_id: string | null;
  /** "1600 – Motor Vehicles" labels, for display. */
  asset_account_label?: string | null;
  accum_depr_account_label?: string | null;
  depr_expense_account_label?: string | null;
  disposal_gain_account_label?: string | null;
  disposal_loss_account_label?: string | null;
  is_active: boolean;
  asset_count?: number;
};

export type FaSubCategory = { id: string; category_id: string; category_name?: string; name: string; is_active: boolean };

/* ---------------------------------------------------------------- assets */

export type FaAsset = {
  id: string;
  asset_no: string;
  name: string;
  category_id: string;
  category_name: string | null;
  category_icon: string | null;
  sub_category_id: string | null;
  sub_category_name: string | null;
  location_id: string | null;
  location_name: string | null;
  department_id: string | null;
  department_name: string | null;
  custodian_employee_id: string | null;
  custodian_name: string | null;
  status: FaAssetStatus;
  is_active: boolean;
  purchase_date: string;
  purchase_cost: number;
  supplier_id: string | null;
  supplier_name: string | null;
  supplier_code: string | null;
  invoice_no: string | null;
  depreciation_method: FaDepreciationMethod;
  useful_life_years: number;
  reducing_rate: number | null;
  residual_value: number;
  depreciation_start_date: string;
  opening_accumulated_depreciation: number;
  accumulated_depreciation: number;
  net_book_value: number;
  /** Net revaluation added to the cost (IAS 16 revaluation model); 0 when never revalued. */
  revaluation_amount: number;
  /** This asset's balance in the revaluation surplus (equity). */
  revaluation_reserve: number;
  /** Purchase cost + revaluation: the gross carrying amount depreciated. */
  carrying_cost: number;
  last_revaluation_date: string | null;
  /** Straight line restart after a revaluation (carrying amount and months left then). */
  reval_base: number | null;
  reval_months: number | null;
  last_depreciation_date: string | null;
  /** Depreciation for the next month at today's values. */
  monthly_depreciation: number;
  /** Reducing balance: the annual rate in use (the one entered, or worked out from the life). */
  reducing_rate_used: number | null;
  next_depreciation_date: string | null;
  serial_no: string | null;
  model: string | null;
  registration_no: string | null;
  remarks: string | null;
  disposed_on: string | null;
  /** Latest photo uploaded to the asset (attachments, module fixed_asset). */
  image_url: string | null;
  created_at: string;
  updated_at: string;
};

export type FaAssetListRow = Pick<
  FaAsset,
  | "id"
  | "asset_no"
  | "name"
  | "category_name"
  | "category_icon"
  | "sub_category_name"
  | "location_name"
  | "department_name"
  | "custodian_name"
  | "status"
  | "is_active"
  | "purchase_date"
  | "purchase_cost"
  | "accumulated_depreciation"
  | "net_book_value"
  | "depreciation_method"
  | "serial_no"
>;

export type FaAssetPayload = {
  asset_no?: string;
  name: string;
  category_id: string;
  sub_category_id?: string | null;
  location_id: string;
  department_id?: string | null;
  custodian_employee_id?: string | null;
  is_active: boolean;
  purchase_date: string;
  purchase_cost: number;
  supplier_id?: string | null;
  invoice_no?: string | null;
  depreciation_method: FaDepreciationMethod;
  useful_life_years: number;
  reducing_rate?: number | null;
  residual_value: number;
  depreciation_start_date: string;
  opening_accumulated_depreciation?: number;
  serial_no?: string | null;
  model?: string | null;
  registration_no?: string | null;
  remarks?: string | null;
};

export type FaAssetFilters = {
  search?: string;
  categoryId?: string | null;
  locationId?: string | null;
  status?: FaAssetStatus | "ALL" | null;
  /** Leave out disposed assets (asset lookups for transfers and disposals). */
  excludeDisposed?: boolean;
};

export type FaAssetSummary = {
  total: number;
  cost: number;
  accumulated: number;
  nbv: number;
  thisYearDepreciation: number;
  /** Company base currency, e.g. GBP. */
  currencyCode: string;
};

export type FaHistoryEntry = {
  id: string;
  event_type: string;
  event_date: string;
  reference_type: string | null;
  reference_id: string | null;
  description: string;
  created_by_name: string | null;
  created_at: string;
};

/** One month of an asset's projected schedule. */
export type FaScheduleRow = {
  period: string; // YYYY-MM
  opening_nbv: number;
  amount: number;
  accumulated: number;
  closing_nbv: number;
  posted: boolean;
};

/* ---------------------------------------------------------------- dashboard */

export type FaDashboard = {
  summary: FaAssetSummary;
  valueTrend: { year: number; cost: number; nbv: number }[];
  byCategory: { category: string; count: number; cost: number }[];
  recent: Pick<FaAsset, "id" | "asset_no" | "name" | "category_name" | "purchase_cost" | "net_book_value" | "status">[];
  upcoming: { id: string; asset_no: string; name: string; monthly: number; next_date: string | null }[];
};

/* ---------------------------------------------------------------- depreciation */

export type FaDepreciationLine = {
  asset_id: string;
  asset_no: string;
  name: string;
  category_id: string;
  category_name: string | null;
  location_name: string | null;
  method: FaDepreciationMethod;
  purchase_cost: number;
  useful_life_years: number;
  residual_value: number;
  opening_nbv: number;
  amount: number;
  accumulated_after: number;
  closing_nbv: number;
  last_run: string | null;
  next_run: string | null;
  /**
   * Due: to depreciate this period · Posted: already posted · Scheduled: starts later ·
   * Behind: an earlier month has not been run yet · Complete: nothing left to depreciate
   */
  state: "DUE" | "POSTED" | "SCHEDULED" | "BEHIND" | "COMPLETE";
  image_url: string | null;
};

export type FaDepreciationRun = {
  id: string;
  run_no: string;
  period_start: string;
  period_end: string;
  posting_date: string;
  status: FaRunStatus;
  asset_count: number;
  total_amount: number;
  journal_entry_id: string | null;
  journal_entry_no: string | null;
  notes: string | null;
  posted_at: string | null;
  created_at: string;
};

export type FaJournalPreviewLine = { account_id: string; account_label: string; description: string; debit: number; credit: number };

/** GET /api/fixed-assets/depreciation */
export type FaDepreciationSchedule = {
  period: { start: string; end: string; label: string };
  lines: FaDepreciationLine[];
  summary: {
    dueCount: number;
    dueAmount: number;
    postedAmount: number;
    /** Assets already depreciated for the month (by any posted run). */
    postedCount: number;
    /** Assets waiting for an earlier month to be run, and the earliest such month (YYYY-MM). */
    behindCount: number;
    behindFrom: string | null;
    accumulated: number;
    nbv: number;
  };
  /** The month's draft run, if any. */
  run: FaDepreciationRun | null;
  /** Runs posted for the month, oldest first (a further run posts assets added after one). */
  postedRuns: FaDepreciationRun[];
  currencyCode: string;
  journalPreview: FaJournalPreviewLine[];
  /** Categories with due assets but no expense / accumulated depreciation account. */
  missingAccounts: string[];
};

/* ---------------------------------------------------------------- transfers */

export type FaTransfer = {
  id: string;
  transfer_no: string;
  transfer_date: string;
  asset_id: string;
  asset_no: string;
  asset_name: string;
  from_location_name: string | null;
  to_location_name: string | null;
  from_department_name: string | null;
  to_department_name: string | null;
  from_custodian_name: string | null;
  to_custodian_name: string | null;
  reason: string;
  notes: string | null;
  book_value: number;
  status: "COMPLETED" | "CANCELLED";
  created_by_name: string | null;
  created_at: string;
};

export type FaTransferPayload = {
  transfer_date: string;
  asset_id: string;
  to_location_id?: string | null;
  to_department_id?: string | null;
  to_custodian_id?: string | null;
  reason: string;
  notes?: string | null;
};

/* ---------------------------------------------------------------- disposals */

export type FaDisposal = {
  id: string;
  disposal_no: string;
  disposal_date: string;
  asset_id: string;
  asset_no: string;
  asset_name: string;
  disposal_type: FaDisposalType;
  disposal_to_party_id: string | null;
  disposal_to_name: string | null;
  disposal_value: number;
  proceeds_account_id: string | null;
  proceeds_account_label?: string | null;
  /** Name typed in when no party is linked. */
  disposal_to_text?: string | null;
  cost_at_disposal: number | null;
  accumulated_at_disposal: number | null;
  book_value_at_disposal: number | null;
  gain_loss: number | null;
  status: FaDisposalStatus;
  journal_entry_no: string | null;
  notes: string | null;
  created_at: string;
};

export type FaDisposalPayload = {
  disposal_date: string;
  asset_id: string;
  disposal_type: FaDisposalType;
  disposal_to_party_id?: string | null;
  disposal_to_name?: string | null;
  disposal_value: number;
  proceeds_account_id?: string | null;
  notes?: string | null;
  /** Post straight away (G/L + asset disposed) instead of saving a draft. */
  post?: boolean;
};

export type FaDisposalPreview = {
  cost: number;
  accumulated: number;
  /** Includes depreciation still to post up to the disposal date (not added automatically). */
  book_value: number;
  disposal_value: number;
  gain_loss: number;
};
