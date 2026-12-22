// lib/services/finance/opening-balances/customer-supplier-opening-balance.types.ts

import type { ObStatus, PartyDocType } from "@/lib/finance/opening-balance-rules";

export type OpeningBalancePartyType = "customer" | "supplier";

export type OpeningBalanceDocumentType = PartyDocType;

export type OpeningBalanceRow = {
  id: string;
  company_id: string;

  party_id: string;
  party_code: string | null;
  party_name: string;

  posting_date: string;

  doc_type: OpeningBalanceDocumentType;
  doc_no: string;
  external_ref_no: string;
  description: string;

  /** null = company base currency */
  currency_id: string | null;
  currency_code: string;

  /** In the document currency. */
  debit: number;
  credit: number;
  exchange_rate: number;

  /** (debit - credit) × exchange rate, in the base currency. */
  amount_lcy: number;

  status: ObStatus;
  posted_at: string | null;
  general_ledger_document_no: string | null;

  created_at: string;
  updated_at: string;
};
