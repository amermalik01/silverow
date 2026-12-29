// lib/constants/table-configs/bank-feed.ts
// Default columns of the Finance › Bank Feed tables. Choices for the drop-down filters are added by the pages.

import type { ColumnConfig, DataType } from "@/types/table";

type Column = [columnKey: string, label: string, dataType: DataType, columnWidth: number, hidden?: boolean];

const toColumns = (columns: Column[]): ColumnConfig[] =>
  columns.map(([columnKey, label, dataType, columnWidth, hidden], index) => ({
    columnKey,
    label,
    dataType,
    isVisible: !hidden,
    isPinned: false,
    columnOrder: index + 1,
    columnWidth,
  }));

export const LINE_STATUS_OPTIONS = [
  { value: "unmatched", label: "To match" },
  { value: "proposed", label: "Waiting for approval" },
  { value: "matched", label: "Matched" },
  { value: "reconciled", label: "Reconciled" },
  { value: "ignored", label: "Ignored" },
];

export const ACCOUNT_TYPE_OPTIONS = [
  { value: "bank", label: "Bank account" },
  { value: "credit_card", label: "Credit card" },
];

export const ACTIVE_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

export const RECONCILIATION_STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "finalised", label: "Finalised" },
];

export const bankFeedLinesConfig = toColumns([
  ["txn_date", "Date", "date", 110],
  ["account_name", "Account", "text", 150],
  ["description", "Description", "text", 280],
  ["reference", "Reference", "text", 130],
  ["counterparty", "Counterparty", "text", 150, true],
  ["money_in", "Money In", "number", 115],
  ["money_out", "Money Out", "number", 115],
  ["balance", "Balance", "number", 115, true],
  ["status", "Status", "select", 150],
  ["import_no", "Import", "text", 100, true],
  ["actions", "Actions", "text", 100],
]);

export const bankFeedImportsConfig = toColumns([
  ["import_no", "Import No", "text", 105],
  ["account_name", "Account", "text", 160],
  ["file_name", "File", "text", 200],
  ["statement_from", "From", "date", 110],
  ["statement_to", "To", "date", 110],
  ["line_count", "Lines", "number", 80],
  ["duplicate_count", "Skipped", "number", 85, true],
  ["matched_count", "Matched", "number", 90],
  ["total_in", "Money In", "number", 120],
  ["total_out", "Money Out", "number", 120],
  ["closing_balance", "Closing Balance", "number", 130, true],
  ["created_at", "Imported", "date", 115],
  ["created_by_name", "By", "text", 130],
  ["actions", "Actions", "text", 90],
]);

export const bankFeedReconciliationsConfig = toColumns([
  ["rec_no", "Rec No", "text", 100],
  ["account_name", "Account", "text", 170],
  ["statement_date", "Statement Date", "date", 130],
  ["opening_balance", "Opening", "number", 120],
  ["cleared_total", "Cleared", "number", 120],
  ["closing_balance", "Closing", "number", 120],
  ["difference", "Difference", "number", 110],
  ["item_count", "Entries", "number", 85],
  ["status", "Status", "select", 110],
  ["finalised_at", "Finalised", "date", 115],
  ["actions", "Actions", "text", 90],
]);

export const bankFeedAccountsConfig = toColumns([
  ["name", "Account", "text", 180],
  ["account_type", "Type", "select", 120],
  ["gl_account", "G/L Account", "text", 190],
  ["bank_name", "Bank", "text", 130, true],
  ["account_mask", "Number", "text", 100],
  ["currency", "Currency", "text", 85, true],
  ["ledger_balance", "Ledger Balance", "number", 130],
  ["statement_balance", "Statement Balance", "number", 140],
  ["statement_date", "Statement Date", "date", 125, true],
  ["last_import_at", "Last Import", "date", 115],
  ["unmatched_count", "To Match", "number", 95],
  ["reconciled_date", "Reconciled To", "date", 120],
  ["is_active", "Status", "select", 100],
  ["actions", "Actions", "text", 90],
]);
