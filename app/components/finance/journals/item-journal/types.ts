// app/components/finance/journals/item-journal/types.ts

import type { ItemLookupRecord } from "../../../shared/modals/ItemLookupModal";

export type ItemJournalTransactionType = "Positive Entry" | "Negative Entry";

export type StockStatus = "allocated" | "partial" | "unallocated" | "overallocated";

export type ApiResponse = {
  message?: string;
  error?: string;
  data?: unknown;
};

export type ItemJournalLineRow = {
  _stableKey: string;
  /** Id of the saved journal line (empty for a new line). */
  journal_line_id?: string;

  posting_date: string;
  transaction_type: ItemJournalTransactionType;

  item_id: string;
  item_no: string;
  item_description: string;
  /** Batch / serial tracking of the item (positive entries must follow it). */
  tracking_type?: "NONE" | "BATCH" | "SERIAL" | "BATCH_SERIAL";

  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;

  location_id: string;
  location_name: string;

  quantity: number;
  uom: string;

  cost_per_unit: number;
  amount: number;

  balancing_account_id: string;
  balancing_display_name: string;

  // allocations: StockAllocationRecord[];
  // initialAllocations?: StockAllocationRecord[];

  allocations: ItemJournalAllocationRecord[];
  initialAllocations?: ItemJournalAllocationRecord[];

  stock_status: StockStatus;
  is_allocated: boolean;
};

export type WarehouseOption = {
  id: string;
  name: string;
  code?: string;
};

export type LocationOption = {
  id: string;
  title: string;
  warehouse_id: string;
};

export type JournalMetadata = {
  entry_no: string;
  entry_date: string;
  reference?: string;
  notes?: string;
  /** Balancing G/L account for every line (header field). */
  balancing_account_id?: string;
  balancing_display_name?: string;
};

export type UseItemJournalOptions = {
  /** Runs after a successful save, before leaving the page (e.g. upload files). */
  afterSave?: (journalId: string) => Promise<void>;
};

export type ItemModalState = {
  index: number;
  type: "item";
  target: "item";
};

export type GLModalState = {
  index: number;
  type: "balancing_account";
  target: "gl";
};

export type ItemJournalFormProps = {
  slug?: string;
  journalId?: string;
  apiBase: string;
  redirectPath: string;
  readOnly?: boolean;
};

export type BuildItemLine = (
  item: ItemLookupRecord,
) => Promise<ItemJournalLineRow>;

export type ItemJournalAllocationRecord = {
  id?: string | null;

  source_allocation_id?: string | null;
  inbound_entry_id?: string | null;

  location_id: string;
  location_name: string;


  expiry_date?: string;
  date_received?: string;
  prod_date?: string;

  batch_no?: string;
  bin_code?: string;
  sequence_no?: string;
  serial_no?: string;

  quantity: number;

  available_quantity?: number;

  unit_cost?: number;
};

/* ------------------------------------------------------------------ *
 * Stock allocation record types (moved here from the retired
 * shared/modals/StockAllocationModal.tsx; the item journal now uses the
 * PO / SO allocation modals).
 * ------------------------------------------------------------------ */

export type StockAllocationRecord = {
  id?: string | null;
  source_allocation_id?: string | null;
  inbound_entry_id?: string | null;

  location_id: string;
  location_name: string;

  expiry_date?: string;
  date_received?: string;
  prod_date?: string;

  batch_no?: string;
  bin_code?: string;
  sequence_no?: string;
  serial_no?: string;

  quantity: number;
  available_quantity?: number;
  unit_cost?: number;
};

export type StockSequenceRecord = {
  location_id: string;
  location_name: string;
  batch_no: string;
  sequence_no: string;
  serial_no: string;
  date_received: string;
  prod_date: string;
  expiry_date: string;
  available_quantity: number;
  unit_cost?: number;
};

export type AvailableStockRecord = {
  id: string;
  source_allocation_id: string;
  inbound_entry_id: string | null;
  location_id: string;
  location_name: string;
  date_received: string;
  prod_date: string;
  expiry_date: string;
  batch_no: string;
  bin_code: string;
  serial_no: string;
  available_quantity: number;
  unit_cost: number;
};
