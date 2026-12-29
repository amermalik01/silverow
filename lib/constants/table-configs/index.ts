// lib/constants/table-configs/index.ts

import { ColumnConfig } from "@/types/table";

import { purchaseOrdersConfig } from "./purchase-orders";
import { purchaseInvoicesConfig } from "./purchase-invoices";

import { debitNotesConfig } from "./debit-note";
import { postedDebitNotesConfig } from "./posted-debit-note";

import { partyColumnsConfig } from "./parties";

import { SRM_VendorsConfig } from "./srm_vendors";
import { suppliersConfig } from "./suppliers";

import { crmProspectsConfig } from "./crm-prospects";

import { CRM_LeadConfig } from "./crm_leads";
import { customersConfig } from "./customers";

import { supportTicketsColumnsConfig } from "./support-tickets";

import { salesQuotesConfig } from "./sales-quotes";
import { salesOrdersConfig } from "./sales-orders";
import { salesInvoicesConfig } from "./sales-invoices";

import { creditNoteConfig } from "./credit-note";
import { postedCreditNoteConfig } from "./posted-credit-note";

import { itemColumnsConfig } from "./Items";
import { EmployeeConfig } from "./Employee";
import { expenseClaimsConfig, expenseEmployeesConfig, expensePayoutsConfig, myExpensesConfig } from "./Expenses";

import { postedLedgerEntriesConfig } from "./posted-ledger-entries";
import { journalsColumnsConfig } from "./journals";

import { partyLedgerActivityColumnsConfig } from "./party-ledger-activity";
import { stockTransferColumnsConfig } from "./stock-transfer";

import { sitesColumnsConfig } from "./sites";
import { fixedAssetsColumnsConfig } from "./fixed-assets";
import { payRunsConfig, payrollEmployeesConfig } from "./payroll";
import { bankFeedAccountsConfig, bankFeedImportsConfig, bankFeedLinesConfig, bankFeedReconciliationsConfig } from "./bank-feed";

export const DEFAULT_CONFIGS: Record<string, ColumnConfig[]> = {
  purchase_orders: purchaseOrdersConfig,
  purchase_invoices: purchaseInvoicesConfig,

  debit_notes: debitNotesConfig,
  posted_debit_notes: postedDebitNotesConfig,

  sales_quotes: salesQuotesConfig,
  sales_orders: salesOrdersConfig,
  sales_invoices: salesInvoicesConfig,

  credit_note: creditNoteConfig,
  posted_credit_note: postedCreditNoteConfig,

  supplier_journals: journalsColumnsConfig,
  customer_journals: journalsColumnsConfig,
  general_journals: journalsColumnsConfig,
  item_journals: journalsColumnsConfig,
  stock_transfer_orders: stockTransferColumnsConfig,

  parties: partyColumnsConfig,
  support_tickets: supportTicketsColumnsConfig,

  srm_vendors: SRM_VendorsConfig,
  suppliers: suppliersConfig,

  crm_leads: CRM_LeadConfig,
  crm_prospects: crmProspectsConfig,
  customers: customersConfig,

  inventory_items: itemColumnsConfig,
  energy_sites: sitesColumnsConfig,
  fixed_assets: fixedAssetsColumnsConfig,

  hr_employees: EmployeeConfig,
  hr_expense_claims: expenseClaimsConfig,
  hr_expense_payouts: expensePayoutsConfig,
  hr_expense_employees: expenseEmployeesConfig,
  my_expenses: myExpensesConfig,
  hr_pay_runs: payRunsConfig,
  hr_payroll_employees: payrollEmployeesConfig,

  bank_feed_lines: bankFeedLinesConfig,
  bank_feed_imports: bankFeedImportsConfig,
  bank_feed_reconciliations: bankFeedReconciliationsConfig,
  bank_feed_accounts: bankFeedAccountsConfig,

  posted_ledger_entries: postedLedgerEntriesConfig,
  party_ledger_activity: partyLedgerActivityColumnsConfig,
  
};

export function getDefaultTableConfig(moduleKey: string): ColumnConfig[] {
  return DEFAULT_CONFIGS[moduleKey] || [];
}
