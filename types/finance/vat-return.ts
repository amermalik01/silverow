// types/finance/vat-return.ts
// VAT returns: submitted online to HMRC (Making Tax Digital) or recorded as submitted by other means.

import type { VatBox } from "@/lib/reports/vat-boxes";

export type VatReturnMethod = "hmrc" | "other";
export type VatReturnStatus = "submitted" | "cancelled";

export type HmrcEnvironment = "sandbox" | "production";

export type VatSettingsView = {
  vrn: string | null;
  settlement_account: { id: string; code: string; name: string } | null;
  hmrc: {
    /** HMRC_CLIENT_ID / HMRC_CLIENT_SECRET are set on the server */
    configured: boolean;
    environment: HmrcEnvironment;
    connected: boolean;
    connected_at: string | null;
    /** The sign-in lasts 18 months; reconnect before it ends */
    expires_at: string | null;
  };
};

/** What the browser tells the server for HMRC's fraud prevention headers. */
export type HmrcClientInfo = {
  device_id: string;
  user_agent: string;
  timezone: string;
  screens: { width: number; height: number; scaling_factor: number; colour_depth: number };
  window: { width: number; height: number };
  collected_at: string;
};

export type HmrcObligation = {
  /** Never shown to users (HMRC rule); sent back when submitting */
  period_key: string;
  start: string;
  end: string;
  due: string;
  status: "O" | "F";
  received: string | null;
};

export type VatReturnPreview = {
  from: string;
  to: string;
  include_open_before: boolean;
  boxes: VatBox[];
  documents: number;
  /** The settlement journal that would be posted (VAT accounts cleared to the settlement account). */
  journal: { account_code: string; account_name: string; debit: number; credit: number }[];
  settlement_account: { id: string; code: string; name: string } | null;
  currency: string;
};

export type VatReturnRow = {
  id: string;
  return_no: string;
  method: VatReturnMethod;
  status: VatReturnStatus;
  period_from: string;
  period_to: string;
  posting_date: string;
  include_open_before: boolean;
  boxes: VatBox[];
  document_count: number;
  journal_no: string | null;
  reference: string | null;
  notes: string | null;
  hmrc: {
    period_start: string | null;
    period_end: string | null;
    processing_date: string | null;
    form_bundle_number: string | null;
    payment_indicator: string | null;
    charge_ref: string | null;
    receipt_id: string | null;
  } | null;
  submitted_at: string;
  submitted_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
};
