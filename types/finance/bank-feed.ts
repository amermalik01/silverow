// types/finance/bank-feed.ts
// Finance › Bank Feed records, as the API sends them.

import type { ImportTemplate } from "@/lib/finance/bank-feed/statement-parser";

export type { ImportTemplate };

export type LineStatus = "unmatched" | "proposed" | "matched" | "ignored" | "reconciled";
export type EntryKind = "receipt" | "payment" | "journal";
export type EntryStatus = "pending" | "approved" | "rejected";
export type ReconciliationStatus = "draft" | "finalised";

export type FeedAccount = {
  id: string;
  name: string;
  account_type: "bank" | "credit_card";
  gl_account_id: string;
  gl_account_label: string;
  /** Setup › Company › Bank Accounts: name, type, bank, number, currency and G/L account come from it. */
  bank_account_id: string;
  bank_name: string | null;
  account_mask: string | null;
  currency: string;
  feed_method: string;
  import_template: ImportTemplate | null;
  opening_balance: number;
  opening_balance_date: string | null;
  statement_balance: number | null;
  statement_date: string | null;
  last_import_at: string | null;
  reconciled_balance: number | null;
  reconciled_date: string | null;
  ledger_balance: number;
  unmatched_count: number;
  proposed_count: number;
  is_active: boolean;
  notes: string | null;
  created_at: string;
};

/** A company bank account (Setup › Company › Bank Accounts) and its feed setup, if any. */
export type BankAccountOption = {
  id: string;
  name: string;
  bank_name: string | null;
  account_mask: string | null;
  sort_code: string | null;
  account_type: "bank" | "credit_card";
  currency: string;
  gl_account_id: string | null;
  gl_account_label: string | null;
  feed_account_id: string | null;
};

export type FeedAccountPage = { rows: FeedAccount[]; total: number };

export type StatementImport = {
  id: string;
  import_no: string;
  account_id: string;
  account_name: string;
  currency: string;
  source: string;
  file_name: string;
  file_size: number | null;
  statement_from: string | null;
  statement_to: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  line_count: number;
  duplicate_count: number;
  skipped_count: number;
  total_in: number;
  total_out: number;
  matched_count: number;
  warnings: string[];
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
};

export type ImportPage = { rows: StatementImport[]; total: number };

export type StatementLine = {
  id: string;
  account_id: string;
  account_name: string;
  currency: string;
  import_id: string;
  import_no: string;
  line_no: number;
  txn_date: string;
  amount: number;
  description: string;
  reference: string | null;
  counterparty: string | null;
  bank_txn_id: string | null;
  balance: number | null;
  status: LineStatus;
  ignore_reason: string | null;
  matched_total: number;
  match_count: number;
  reconciliation_id: string | null;
  rec_no: string | null;
};

export type LinePage = { rows: StatementLine[]; total: number };

export type GlEntryRow = {
  id: string;
  posting_date: string;
  amount: number;
  document_no: string | null;
  reference: string | null;
  description: string | null;
  source_type: string | null;
  journal_id: string | null;
  party_type: string | null;
  party_name: string;
  matched_line_id: string | null;
  reconciliation_id: string | null;
};

export type Candidate = GlEntryRow & { score: number; date_gap: number; exact: boolean };

export type FeedEntry = {
  id: string;
  line_id: string;
  kind: EntryKind;
  party_type: "customer" | "supplier" | null;
  party_id: string | null;
  party_name: string | null;
  gl_account_id: string | null;
  gl_account_label: string | null;
  amount: number;
  posting_date: string;
  description: string;
  reference: string | null;
  status: EntryStatus;
  journal_id: string | null;
  journal_no: string | null;
  reject_reason: string | null;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
  // The bank line (approvals list)
  account_name?: string;
  currency?: string;
  txn_date?: string;
  line_amount?: number;
  line_description?: string;
};

export type LineDetail = {
  line: StatementLine;
  matches: (GlEntryRow & { match_type: string })[];
  candidates: Candidate[];
  entries: FeedEntry[];
  bank_gl_account_id: string;
  can_post: boolean;
  user_id: string;
  is_admin: boolean;
  /** Settings: days either side of the line's date, and the amount tolerance. */
  match_date_window: number;
  amount_tolerance: number;
  suspense_account: { id: string; label: string } | null;
};

export type Reconciliation = {
  id: string;
  rec_no: string;
  account_id: string;
  account_name: string;
  currency: string;
  statement_date: string;
  opening_balance: number;
  closing_balance: number;
  cleared_total: number;
  difference: number;
  item_count: number;
  status: ReconciliationStatus;
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
  finalised_at: string | null;
  finalised_by_name: string | null;
};

export type ReconciliationPage = { rows: Reconciliation[]; total: number };

export type ReconciliationEntry = GlEntryRow & { cleared: boolean; bank_line_date: string | null; bank_line_description: string | null };

export type ReconciliationDetail = {
  reconciliation: Reconciliation;
  entries: ReconciliationEntry[];
  /** Bank lines up to the statement date that are not matched yet (to do before finalising). */
  open_lines: number;
  /** Latest finalised reconciliation of the account (only that one can be undone). */
  is_latest: boolean;
  statement_balance_hint: number | null;
};

export type PreviewLine = {
  row: number;
  txn_date: string;
  amount: number;
  description: string;
  reference: string | null;
  counterparty: string | null;
  balance: number | null;
  duplicate: boolean;
};

export type ImportPreview = {
  file_name: string;
  file_hash: string;
  already_imported: { import_no: string; created_at: string } | null;
  template: ImportTemplate;
  guessed: boolean;
  headers: string[];
  sample_rows: string[][];
  lines: PreviewLine[];
  line_count: number;
  new_count: number;
  duplicate_count: number;
  skipped: { row: number; reason: string }[];
  skipped_count: number;
  from: string | null;
  to: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_in: number;
  total_out: number;
  warnings: string[];
};

export type BankFeedSettingsRecord = {
  match_date_window: number;
  amount_tolerance: number;
  stale_after_days: number;
  suspense_account_id: string | null;
  suspense_account_label: string | null;
  notify_emails: string | null;
};

export type BankFeedSummary = {
  kpis: {
    to_match: number;
    to_match_amount: number;
    waiting_approval: number;
    stale_accounts: number;
    active_accounts: number;
    last_reconciled: string | null;
    unreconciled_accounts: number;
  };
  monthly: { month: string; money_in: number; money_out: number }[];
  status_counts: { status: LineStatus; count: number }[];
  accounts: FeedAccount[];
  recent_imports: StatementImport[];
  stale_after_days: number;
};
