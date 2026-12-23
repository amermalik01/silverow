// app/components/purchases/debit-notes/DebitNoteLines.tsx
//
// Debit Note lines table.
//
// Performance notes:
//  - Each row is memoised and updated by key (functional updates), so typing in one row
//    doesn't re-render the others.
//  - Picking an item takes one request (warehouse + VAT) instead of two in a row, and is
//    applied to the current lines (an edit made meanwhile is kept).
//  - VAT rates are cached.

"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { DebitNote, DebitNoteLineUI } from "@/types/debit-note";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";

import GLAccountLookupModal, {
  GLAccountLookupRecord,
} from "@/app/components/shared/modals/GLAccountLookupModal";

import WarehouseLookupModal, {
  WarehouseLookupRecord,
} from "@/app/components/shared/modals/WarehouseLookupModal";

import StockDeAllocationModal, {
  StockDeAllocationRecord,
} from "../../shared/modals/StockDeAllocationModal";

import EnergySiteLookupModal, {
  EnergySiteLookupRecord,
} from "@/app/components/shared/modals/EnergySiteLookupModal";

import DebitNoteLineRow, {
  dnLineKey,
  type DnLineRowActions,
  type VatPostingOption,
} from "./DebitNoteLineRow";
import { cachedJson } from "../purchase-orders/utils/poCache";

type Props = {
  lines: DebitNoteLineUI[];
  setLines: React.Dispatch<React.SetStateAction<DebitNoteLineUI[]>>;
  isReadonly?: boolean;

  /** Only the header fields the lines use (memoise it in the form). */
  debitNote: Partial<DebitNote>;
  refreshLines?: () => Promise<void>;
};

const newLineKey = () => `temp-line-${crypto.randomUUID()}`;

/** Amounts of a line from its quantity, cost, discount and VAT (allocations kept). */
export function calculateDnLine(line: Partial<DebitNoteLineUI>): DebitNoteLineUI {
  const qty = Number(line.quantity || 0);
  const price = Number(line.unit_cost || 0);
  const original = qty * price;

  const discountAmount =
    line.discount_type === "PERCENT"
      ? original * (Number(line.discount_value || 0) / 100)
      : Number(line.discount_value || 0);

  const net = original - discountAmount;
  const vat = net * (Number(line.vat_percent || 0) / 100);
  const gross = net + vat;

  const currentAllocations = line.allocations || line.initialAllocations || [];
  const totalReturnQuantity = currentAllocations.reduce(
    (sum, a) => sum + Number(a.return_quantity || 0),
    0,
  );

  return {
    ...(line as DebitNoteLineUI),
    // Keep the line's key: a new random key on every edit would remount the row
    _stableKey: line._stableKey,
    original_amount: original,
    discount_amount: discountAmount,
    net_amount: net,
    vat_amount: vat,
    gross_amount: gross,
    allocations: currentAllocations,
    initialAllocations: line.initialAllocations || currentAllocations,
    is_allocated: qty > 0 && Math.abs(totalReturnQuantity - qty) < 0.000001,
  };
}

function createEmptyLine(lineType: "ITEM" | "GL_ACCOUNT"): DebitNoteLineUI {
  return {
    _stableKey: newLineKey(),
    line_type: lineType,

    item_id: undefined,
    item_code: undefined,
    item_name: undefined,

    gl_account_id: undefined,
    account_code: undefined,
    account_name: undefined,

    description: "",
    quantity: 1,

    unit_cost: 0,
    discount_type: "PERCENT",
    discount_value: 0,

    vat_percent: 0,
    original_amount: 0,
    discount_amount: 0,
    net_amount: 0,
    vat_amount: 0,
    gross_amount: 0,

    warehouse_id: undefined,
    warehouse_code: undefined,
    warehouse_name: undefined,

    is_allocated: false,
    reserved_quantity: 0,

    allocations: [],
    initialAllocations: [],
  } as DebitNoteLineUI;
}

function DebitNoteLines({
  lines,
  setLines,
  isReadonly = false,
  debitNote,
}: Props) {
  const [itemIndex, setItemIndex] = useState<number | null>(null);
  const [glModalOpen, setGlModalOpen] = useState(false);

  // Row the G/L code button was clicked on (kept from the earlier version)
  const [, setGlIndex] = useState<number | null>(null);

  const [warehouseIndex, setWarehouseIndex] = useState<number | null>(null);

  const [vatOptions, setVatOptions] = useState<VatPostingOption[]>([]);

  const [isDeAllocModalOpen, setIsDeAllocModalOpen] = useState(false);

  // Energy site link: the line (by key) whose site is being picked
  const [siteLineKey, setSiteLineKey] = useState<string | null>(null);

  const [activeDeAllocationLineKey, setActiveDeAllocationLineKey] = useState<string | null>(null);

  // Loaded notes carry the VAT business group in vat_business_posting_group_id
  const vatBusinessGroupId =
    debitNote.vat_business_posting_group_id || debitNote.purchase_posting_group_id || "";

  const vatOptionsRef = useRef(vatOptions);
  vatOptionsRef.current = vatOptions;

  const activeDeAllocLine = useMemo(
    () =>
      activeDeAllocationLineKey
        ? (lines.find((line, i) => dnLineKey(line, i) === activeDeAllocationLineKey) ?? null)
        : null,
    [activeDeAllocationLineKey, lines],
  );

  // ---------------------------------------------------------------- VAT options (cached)
  useEffect(() => {
    let alive = true;
    const url = `/api/lookups/vat-rates${vatBusinessGroupId ? `?vat_business_group_id=${encodeURIComponent(vatBusinessGroupId)}` : ""}`;
    cachedJson<{ data?: VatPostingOption[] }>(url)
      .then((json) => {
        if (alive) setVatOptions(json.data || []);
      })
      .catch((err) => console.error("Failed to load VAT options:", err));
    return () => {
      alive = false;
    };
  }, [vatBusinessGroupId]);

  // ---------------------------------------------------------------- row actions (stable)
  const updateLine = useCallback(
    <K extends keyof DebitNoteLineUI>(key: string, field: K, value: DebitNoteLineUI[K]) => {
      setLines((prev) =>
        prev.map((line, idx) => {
          if (dnLineKey(line, idx) !== key) return line;
          const target: DebitNoteLineUI = { ...line, [field]: value };
          if (field === "quantity") {
            // Return allocations must match the quantity again
            target.allocations = [];
            target.initialAllocations = [];
            target.is_allocated = false;
          }
          return calculateDnLine(target);
        }),
      );
    },
    [setLines],
  );

  const changeVat = useCallback(
    (key: string, selectedVatOptionId: string) => {
      const selectedOption = vatOptionsRef.current.find((opt) => opt.id === selectedVatOptionId);
      const vatPercent = selectedOption ? Number(selectedOption.vat_percent || 0) : 0;
      const vatProductGroupId = selectedOption?.vat_product_group_id || selectedOption?.id || "";
      setLines((prev) =>
        prev.map((line, idx) =>
          dnLineKey(line, idx) !== key
            ? line
            : calculateDnLine({ ...line, vat_percent: vatPercent, vat_product_posting_group_id: vatProductGroupId }),
        ),
      );
    },
    [setLines],
  );

  const removeLine = useCallback(
    (key: string) => setLines((prev) => prev.filter((line, idx) => dnLineKey(line, idx) !== key)),
    [setLines],
  );

  const rowActions = useMemo<DnLineRowActions>(
    () => ({
      update: updateLine,
      changeVat,
      pickItem: (index) => setItemIndex(index),
      pickGl: (index) => setGlIndex(index),
      pickWarehouse: (index) => setWarehouseIndex(index),
      allocate: (key) => {
        setActiveDeAllocationLineKey(key);
        setIsDeAllocModalOpen(true);
      },
      pickSite: (key) => setSiteLineKey(key),
      remove: removeLine,
    }),
    [updateLine, changeVat, removeLine],
  );

  // ---------------------------------------------------------------- item picked on a row
  /** One request for the default warehouse and VAT %, then applied to the current lines. */
  const applyItem = async (rowIndex: number, item: ItemLookupRecord) => {
    const targetKey = dnLineKey(lines[rowIndex], rowIndex);
    let defaults: { warehouse: { id: string; code: string; name: string } | null; vat_percent: number } | undefined;
    try {
      const res = await fetch("/api/purchase-orders/item-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplier_id: debitNote.supplier_id || "",
          vat_business_group_id: vatBusinessGroupId,
          items: [{ item_id: item.id, vat_product_group_id: item.vat_product_group_id || null }],
        }),
      });
      if (res.ok) defaults = ((await res.json()) as { data?: Record<string, typeof defaults> }).data?.[item.id];
    } catch (err) {
      console.error("Failed to load the item defaults:", err);
    }

    setLines((prev) =>
      prev.map((line, idx) =>
        dnLineKey(line, idx) !== targetKey
          ? line
          : calculateDnLine({
              ...line,
              line_type: "ITEM",

              item_id: item.id,
              item_code: item.item_code,
              item_name: item.name,
              description: item.description || item.name,

              // Debit notes return at the item's standard cost (as before)
              unit_cost: Number(item.standard_cost || 0),

              uom_id: item.base_uom_id,
              uom_name: item.base_uom_name || line.uom_name,

              vat_percent: Number(defaults?.vat_percent || 0),
              vat_business_posting_group_id: vatBusinessGroupId,
              vat_product_posting_group_id: item.vat_product_group_id || "",

              warehouse_id: defaults?.warehouse?.id,
              warehouse_code: defaults?.warehouse?.code,
              warehouse_name: defaults?.warehouse?.name,

              allocations: [],
              initialAllocations: [],
              is_allocated: false,
            }),
      ),
    );
  };

  // ---------------------------------------------------------------- add lines
  const addGLLine = () => setGlModalOpen(true);

  const handleMultipleGLSelect = (accounts: GLAccountLookupRecord[]) => {
    setGlModalOpen(false);
    if (!accounts.length) return;

    const newLines = accounts.map((account) =>
      calculateDnLine({
        ...createEmptyLine("GL_ACCOUNT"),
        line_type: "GL_ACCOUNT",
        gl_account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        description: account.name,
      }),
    );

    setLines((prev) => [...prev, ...newLines]);
  };

  /** Links (or with null, unlinks) an energy site on the line with this key. */
  const setLineSite = (key: string | null, site: EnergySiteLookupRecord | null) => {
    if (!key) return;
    setLines((prev) =>
      prev.map((line, idx) =>
        dnLineKey(line, idx) !== key
          ? line
          : {
              ...line,
              energy_site_id: site?.id ?? null,
              energy_site_no: site?.site_no ?? null,
              energy_client_site_no: site?.client_site_no || null,
            },
      ),
    );
  };

  const handleSaveDeAllocations = (deAllocationsData: StockDeAllocationRecord[]) => {
    if (!activeDeAllocationLineKey) return;

    setLines((prev) =>
      prev.map((line, idx) => {
        if (dnLineKey(line, idx) !== activeDeAllocationLineKey) return line;

        const totalReturnQuantity = deAllocationsData.reduce(
          (sum, allocation) => sum + Number(allocation.return_quantity || 0),
          0,
        );
        const quantity = Number(line.quantity || 0);

        return {
          ...line,
          allocations: deAllocationsData,
          initialAllocations: deAllocationsData,
          is_allocated: quantity > 0 && Math.abs(totalReturnQuantity - quantity) < 0.000001,
        };
      }),
    );

    setIsDeAllocModalOpen(false);
    setActiveDeAllocationLineKey(null);
  };

  return (
    <div className="space-y-2 w-full text-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
            <Icon icon="tabler:list-details" className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Debit Note Lines
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lines.length} line{lines.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* <Button
            type="button"
            onClick={addLine}
            variant="add_line"
            disabled={isReadonly}
          >
            Add Line
          </Button> */}
          <button
            type="button"
            onClick={addGLLine}
            disabled={isReadonly}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Icon icon="tabler:book-2" className="h-4 w-4" />
            Add G/L
          </button>
        </div>
      </div>
      <div className="w-full overflow-x-auto rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-[#11161D]">
        <table className="w-full table-fixed text-left text-xs border-collapse min-w-[1300px] p-2">
          <colgroup>
            <col className="w-[80px]" />
            <col className="w-[120px]" />
            <col className="w-[180px]" />
            <col className="w-[65px]" />
            <col className="w-[60px]" />
            <col className="w-[150px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[120px]" />
            <col className="w-[90px]" />
            <col className="w-[80px]" />
            <col className="w-[90px]" />
            <col className="w-[80px]" />
            <col className="w-[80px]" />
          </colgroup>
          <thead>
            <tr className="bg-emerald-800 text-[12px] font-semibold tracking-wide text-emerald-50 dark:bg-emerald-900">
              <th className="p-2 w-[80px]">Type</th>
              <th className="p-2 w-[120px]">No</th>
              <th className="p-2 w-[180px]">Description</th>
              <th className="p-2 text-right w-[65px]">Qty</th>
              <th className="p-2 w-[60px]">UOM</th>
              <th className="p-2 w-[150px]">Warehouse</th>
              <th className="p-2 text-right w-[90px]">Unit Price</th>
              <th className="p-2 w-[90px]">Disc. Type</th>
              <th className="p-2 text-right w-[90px]">Discount</th>
              <th className="p-2 text-left w-[120px]">VAT Rate</th>
              <th className="p-2 text-right w-[90px] wrap-break-word">
                Original Amount
              </th>
              <th className="p-2 text-right w-[80px] wrap-break-word">
                Discount Amount
              </th>
              <th className="p-2 text-right w-[90px] wrap-break-word">
                Total Amount
              </th>
              <th className="p-2 text-right w-[80px] wrap-break-word">VAT</th>
              <th className="p-2 text-center w-[112px]">Action</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-[#11161D]">
            {lines.length === 0 && (
              <tr>
                <td colSpan={16} className="p-10 text-center text-slate-500">
                  <Icon icon="tabler:receipt-off" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                  No lines added yet.
                </td>
              </tr>
            )}

            {lines.map((line, index) => {
              const key = dnLineKey(line, index);
              return (
                <DebitNoteLineRow
                  key={key}
                  line={line}
                  index={index}
                  rowKey={key}
                  isReadonly={isReadonly}
                  vatOptions={vatOptions}
                  actions={rowActions}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      {/* MODALS */}
      <ItemLookupModal
        open={itemIndex !== null}
        onClose={() => setItemIndex(null)}
        onSelect={(item: ItemLookupRecord) => {
          if (itemIndex === null) return;
          void applyItem(itemIndex, item);
          setItemIndex(null);
        }}
      />
      <GLAccountLookupModal
        open={glModalOpen}
        onClose={() => setGlModalOpen(false)}
        multiple={true}
        // onSelect={() => {}}
        onSelect={(account) => handleMultipleGLSelect([account])}
        onSelectMultiple={handleMultipleGLSelect}
      />

      <EnergySiteLookupModal
        open={Boolean(siteLineKey)}
        onClose={() => setSiteLineKey(null)}
        selectedId={
          siteLineKey
            ? lines.find((l, i) => dnLineKey(l, i) === siteLineKey)?.energy_site_id ?? null
            : null
        }
        onSelect={(site: EnergySiteLookupRecord) => setLineSite(siteLineKey, site)}
        onClear={() => setLineSite(siteLineKey, null)}
      />

      <WarehouseLookupModal
        open={warehouseIndex !== null}
        itemId={warehouseIndex !== null ? lines[warehouseIndex]?.item_id : undefined}
        onClose={() => setWarehouseIndex(null)}
        onSelect={(warehouse: WarehouseLookupRecord) => {
          if (warehouseIndex === null) return;
          const target = warehouseIndex;
          setLines((prev) =>
            prev.map((line, idx) =>
              idx !== target || line.warehouse_id === warehouse.id
                ? line
                : {
                    ...line,
                    warehouse_id: warehouse.id,
                    warehouse_code: warehouse.code,
                    warehouse_name: warehouse.name,
                    // Return allocations point to stock in the old warehouse: pick again
                    allocations: [],
                    initialAllocations: [],
                    is_allocated: false,
                  },
            ),
          );
          setWarehouseIndex(null);
        }}
      />

      {isDeAllocModalOpen && activeDeAllocLine && (
        <StockDeAllocationModal
          open={isDeAllocModalOpen}
          isReadonly={isReadonly}
          onClose={() => {
            setIsDeAllocModalOpen(false);
            setActiveDeAllocationLineKey(null);
          }}
          requiredQuantity={Number(activeDeAllocLine.quantity || 0)}
          itemId={activeDeAllocLine.item_id}
          warehouseId={activeDeAllocLine.warehouse_id}
          debitNoteLineId={activeDeAllocLine.id}
          purchaseOrderLineId={activeDeAllocLine.purchase_order_line_id}
          purchaseInvoiceLineId={activeDeAllocLine.purchase_invoice_line_id}
          // initialAllocations={
          //   activeDeAllocLine.allocations ||
          //   activeDeAllocLine.initialAllocations ||
          //   []
          // }

          initialAllocations={
            activeDeAllocLine.allocations &&
            activeDeAllocLine.allocations.length > 0
              ? activeDeAllocLine.allocations
              : activeDeAllocLine.initialAllocations &&
                  activeDeAllocLine.initialAllocations.length > 0
                ? activeDeAllocLine.initialAllocations
                : undefined
          }
          itemCode={activeDeAllocLine.item_code}
          itemName={activeDeAllocLine.item_name}
          warehouseName={activeDeAllocLine.warehouse_name}
          onSave={handleSaveDeAllocations}
        />
      )}
    </div>
  );
}

export default memo(DebitNoteLines);
