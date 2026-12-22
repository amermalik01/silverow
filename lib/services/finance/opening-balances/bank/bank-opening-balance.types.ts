// lib/services/finance/opening-balances/bank/bank-opening-balance.types.ts

import type { BankDocType, ObStatus } from "@/lib/finance/opening-balance-rules";

export type BankOpeningBalancePartyType = "customer" | "supplier";

export type BankOpeningBalanceDocumentType = BankDocType;

export type BankOpeningBalanceStatus = ObStatus;

export type BankOpeningBalanceRow = {
  id: string;
  company_id: string;

  bank_account_id: string;
  bank_gl_account_id: string;
  bank_gl_code: string;
  bank_gl_name: string;

  party_type: BankOpeningBalancePartyType;
  party_id: string;
  party_code: string | null;
  party_name: string;

  posting_date: string;

  doc_type: BankOpeningBalanceDocumentType;
  doc_no: string;
  external_ref_no: string;
  description: string;

  /** null = company base currency */
  currency_id: string | null;
  currency_code: string;

  /** In the line currency: debit = money in the bank, credit = overdraft / money out. */
  debit: number;
  credit: number;
  exchange_rate: number;

  /** (debit - credit) × exchange rate, in the base currency. */
  amount_lcy: number;

  status: BankOpeningBalanceStatus;
  posted_at: string | null;
  general_ledger_document_no: string | null;

  created_at: string;
  updated_at: string;
};

export type BankOpeningBalanceQuery = {
  bankAccountId?: string;
  partyId?: string;
  partyType?: BankOpeningBalancePartyType;
  status?: BankOpeningBalanceStatus;
};
