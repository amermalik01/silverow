// app/components/inventory/stock-transfer/transfer-stock/types.ts

import type { ItemLookupRecord } from "@/app/components/shared/modals/ItemLookupModal";

import type {
  ST_StockAllocationRecord,
} from "@/app/components/shared/modals/ST_StockAllocationModal";

export type TransferStockFormMode = "create" | "edit" | "view";

export type TransferValidationErrors = Record<string, string>;

export type TransferAllocationRecord = ST_StockAllocationRecord;

export type WarehouseOption = {
  id: string;
  name: string;
  code: string;
};

/** An item's stock in one location (stock ledger), for the "Location (qty)" labels. */
export type LocationStock = {
  location_id: string;
  location_name: string;
  on_hand: number;
  /** On hand less what other unposted transfers already hold. */
  available: number;
};

export type LocationOption = {
  id: string;
  warehouse_id: string;
  name: string;
  title?: string;
  code?: string | null;
};

export type TransferStockLine = {
  _stableKey: string;

  id?: string;

  item_id: string;
  item_code: string;
  item_description: string;

  qty: number;
  uom: string;

  from_location_id: string;
  from_location_name: string;

  to_location_id: string;
  to_location_name: string;

  // allocations: TransferAllocationRecord[];
  // initialAllocations?: TransferAllocationRecord[];

  allocations: ST_StockAllocationRecord[];
  initialAllocations: ST_StockAllocationRecord[];
};

export type TransferMetadata = {
  transfer_no: string;
  transfer_date?: string;

  warehouse_from_id: string;
  warehouse_to_id: string;

  in_transit_code: string;
  po_no: string;
  shipping_agent: string;
  shipping_charge: number;
  notes: string;
};

export type DBTransferLine = {
  id: string;

  item_id: string;
  item_code: string;

  qty: number | string;

  uom?: string | null;

  from_location_id?: string | null;
  to_location_id?: string | null;

  from_location_name?: string | null;
  to_location_name?: string | null;

  item_description?: string | null;
  item_name?: string | null;

  allocations?: TransferAllocationRecord[];
};

export type DBTransferHeader = {
  id: string;
  transfer_no: string;

  transfer_date: string;

  warehouse_from_id: string;
  warehouse_to_id: string;

  in_transit_code?: string | null;
  po_no?: string | null;
  shipping_agent?: string | null;
  shipping_charge?: number | string | null;
  notes?: string | null;

  is_posted?: boolean | null;
};

export type TransferDocumentResponse = {
  transfer: DBTransferHeader;
  lines: DBTransferLine[];
};

export type TransferApiResponse = {
  success?: boolean;
  message?: string;
  error?: string;
  data?: unknown;
};

export type TransferStockFormProps = {
  slug?: string;
  transferStockId?: string;
  mode?: TransferStockFormMode;
  redirectPath?: string;
  onSuccess?: () => void;
};

/** Saved template (see lib/services/inventory/transfer-template.service.ts). */
export type TransferTemplateLine = {
  item_id: string;
  item_code: string;
  item_description: string;
  uom: string;
  qty: number;
  from_location_id: string;
  from_location_name: string;
  to_location_id: string;
  to_location_name: string;
};

export type TransferTemplateData = {
  warehouse_from_id: string;
  warehouse_to_id: string;
  in_transit_code: string;
  shipping_agent: string;
  notes: string;
  lines: TransferTemplateLine[];
};

export type UseTransferStockOptions = {
  /** Runs after each successful save with the transfer id (e.g. upload attachments). */
  afterSave?: (transferId: string) => Promise<void>;
};

export type TransferItemModalState = {
  index: number;
  type: "item";
  target: "item";
};

// export type TransferStockAllocationProps = {
//   existingSequences?: StockSequenceRecord[];
//   availableStock?: AvailableStockRecord[];
// };

export interface TransferStockAllocation {
  source_allocation_id: string;
  inbound_entry_id: string | null;

  location_id: string;
  location_name: string;

  batch_no: string;
  bin_code: string;
  serial_no: string;

  expiry_date: string;
  date_received: string;
  prod_date: string;

  quantity: number;
  available_qty: number;
  unit_cost: number;
}

export type BuildTransferLine = (item: ItemLookupRecord) => TransferStockLine;
