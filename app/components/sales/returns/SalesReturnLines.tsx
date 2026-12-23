// app/components/sales/returns/SalesReturnLines.tsx
//
// Credit Note lines table.
//
// Performance notes:
//  - Each row is memoised and updated by key (functional updates), so typing in one row
//    doesn't re-render the others.
//  - Picking items takes one request for all of them (warehouse + VAT) instead of two in a
//    row per item, applied to the current lines.
//  - VAT rates are cached.

"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import {
  SalesReturn,
  SalesReturnAllocation,
  SalesReturnLineUI,
} from "@/types/sales-return";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";

import GLAccountLookupModal, {
  GLAccountLookupRecord,
} from "@/app/components/shared/modals/GLAccountLookupModal";

import WarehouseLookupModal, {
  WarehouseLookupRecord,
} from "@/app/components/shared/modals/WarehouseLookupModal";

import SalesReturn_StockAllocationModal from "@/app/components/shared/modals/SalesReturn_StockAllocationModal";
import EnergySiteLookupModal, {
  EnergySiteLookupRecord,
} from "@/app/components/shared/modals/EnergySiteLookupModal";

import SalesReturnLineRow, {
  cnLineKey,
  type CnLineRowActions,
  type VatPostingOption,
} from "./SalesReturnLineRow";
import { cachedJson } from "@/app/components/purchases/purchase-orders/utils/poCache";

type ReturnAllocationRecord = SalesReturnAllocation;

type Props = {
  lines: SalesReturnLineUI[];
  setLines: React.Dispatch<React.SetStateAction<SalesReturnLineUI[]>>;
  isReadonly?: boolean;
  /** Only the header fields the lines use (memoise it in the form). */
  salesReturn: Partial<SalesReturn>;
  refreshLines?: () => Promise<void>;
};

const newLineKey = () => `tmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Amounts of a line from its quantity, price, discount and VAT (allocations kept). */
export function calculateCnLine(line: Partial<SalesReturnLineUI>): SalesReturnLineUI {
  const qty = Number(line.quantity || 0);
  const price = Number(line.unit_price || 0);
  const original = qty * price;

  let discountAmount = 0;
  if (line.discount_type === "PERCENT") {
    discountAmount = original * (Number(line.discount_value || 0) / 100);
  } else {
    discountAmount = Number(line.discount_value || 0);
  }

  discountAmount = Math.min(Math.max(discountAmount, 0), Math.max(original, 0));

  const net = Math.max(original - discountAmount, 0);
  const vat = net * (Number(line.vat_percent || 0) / 100);
  const gross = net + vat;

  return {
    ...(line as SalesReturnLineUI),

    original_amount: original,
    discount_amount: discountAmount,
    net_amount: net,
    vat_amount: vat,
    gross_amount: gross,

    line_amount: net,
    line_total: gross,
  };
}

function createEmptyLine(lineType: "ITEM" | "GL_ACCOUNT" | "COMMENT"): SalesReturnLineUI {
  return {
    _key: newLineKey(),
    line_type: lineType,

    item_id: undefined,
    item_code: undefined,
    item_name: undefined,

    gl_account_id: undefined,
    account_code: undefined,
    account_name: undefined,

    description: "",
    quantity: 1,
    unit_price: 0,

    discount_type: "PERCENT",
    discount_value: 0,
    vat_percent: 0,

    original_amount: 0,
    discount_amount: 0,
    net_amount: 0,
    vat_amount: 0,
    gross_amount: 0,
    line_amount: 0,
    line_total: 0,

    warehouse_id: undefined,
    warehouse_code: undefined,
    warehouse_name: undefined,

    uom_id: undefined,
    uom_name: undefined,

    returned_quantity: 0,
  } as SalesReturnLineUI;
}

function SalesReturnLines({
  lines,
  setLines,
  isReadonly = false,
  salesReturn,
}: Props) {
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [glModalOpen, setGlModalOpen] = useState(false);

  const [itemIndex, setItemIndex] = useState<number | null>(null);
  const [glIndex, setGlIndex] = useState<number | null>(null);

  const [warehouseIndex, setWarehouseIndex] = useState<number | null>(null);
  const [vatOptions, setVatOptions] = useState<VatPostingOption[]>([]);

  const [isAllocationModalOpen, setIsAllocationModalOpen] = useState(false);

  // Energy site link: the line (by stable key) whose site is being picked
  const [siteLineKey, setSiteLineKey] = useState<string | null>(null);
  const [activeAllocationLineId, setActiveAllocationLineId] = useState<string | null>(null);

  const vatBusinessGroupId = salesReturn.vat_business_posting_group_id || "";

  // Latest values for the stable callbacks below
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const contextRef = useRef({ vatBusinessGroupId, customerId: salesReturn.customer_id || "", isReadonly });
  contextRef.current = { vatBusinessGroupId, customerId: salesReturn.customer_id || "", isReadonly };
  const vatOptionsRef = useRef(vatOptions);
  vatOptionsRef.current = vatOptions;

  const activeAllocationLine = useMemo(() => {
    if (!activeAllocationLineId) return null;
    return lines.find((l, i) => cnLineKey(l, i) === activeAllocationLineId) || null;
  }, [activeAllocationLineId, lines]);

  // ---------------------------------------------------------------- VAT options (cached)
  useEffect(() => {
    let alive = true;
    const url = `/api/lookups/vat-rates${vatBusinessGroupId ? `?vat_business_group_id=${encodeURIComponent(vatBusinessGroupId)}` : ""}`;
    cachedJson<{ data?: VatPostingOption[] }>(url)
      .then((json) => {
        if (alive) setVatOptions(json.data || []);
      })
      .catch((error) => {
        console.error("Failed to load VAT options:", error);
        if (alive) setVatOptions([]);
      });
    return () => {
      alive = false;
    };
  }, [vatBusinessGroupId]);

  // ---------------------------------------------------------------- row actions (stable)
  const updateLine = useCallback(
    <K extends keyof SalesReturnLineUI>(key: string, field: K, value: SalesReturnLineUI[K]) => {
      if (contextRef.current.isReadonly) return;
      setLines((prev) =>
        prev.map((line, idx) => {
          if (cnLineKey(line, idx) !== key) return line;
          let nextValue = value;
          if (field === "quantity") {
            // A line from a sales invoice can't credit more than is left on it
            const maxAllowed = line.max_invoice_qty;
            if (maxAllowed !== undefined && maxAllowed !== null && Number(value) > Number(maxAllowed)) {
              toast.error(`Quantity cannot exceed the ${maxAllowed} left to credit on the sales invoice`);
              nextValue = maxAllowed as SalesReturnLineUI[K];
            }
          }
          const target: SalesReturnLineUI = { ...line, [field]: nextValue };
          if (field === "quantity" && (target.line_type || "ITEM") === "ITEM" && Number(nextValue) !== Number(line.quantity)) {
            // Return allocations must match the quantity again (the modal offers them anew)
            target.allocations = [];
            target.initialAllocations = [];
          }
          return calculateCnLine(target);
        }),
      );
    },
    [setLines],
  );

  const changeVat = useCallback(
    (key: string, selectedVatOptionId: string) => {
      const selectedOption = vatOptionsRef.current.find((option) => option.id === selectedVatOptionId);
      const vatPercent = selectedOption ? Number(selectedOption.vat_percent || 0) : 0;
      const vatProductGroupId = selectedOption?.vat_product_group_id || selectedOption?.id || "";
      setLines((prev) =>
        prev.map((line, idx) =>
          cnLineKey(line, idx) !== key
            ? line
            : calculateCnLine({ ...line, vat_percent: vatPercent, vat_product_posting_group_id: vatProductGroupId }),
        ),
      );
    },
    [setLines],
  );

  const removeLine = useCallback(
    (key: string) => {
      if (contextRef.current.isReadonly) return;
      setLines((prev) => prev.filter((line, idx) => cnLineKey(line, idx) !== key));
    },
    [setLines],
  );

  const rowActions = useMemo<CnLineRowActions>(
    () => ({
      update: updateLine,
      changeVat,
      pickItem: (index) => {
        setItemIndex(index);
        setItemModalOpen(true);
      },
      pickGl: (index) => {
        setGlIndex(index);
        setGlModalOpen(true);
      },
      pickWarehouse: (index) => setWarehouseIndex(index),
      allocate: (key) => {
        setActiveAllocationLineId(key);
        setIsAllocationModalOpen(true);
      },
      pickSite: (key) => setSiteLineKey(key),
      remove: removeLine,
    }),
    [updateLine, changeVat, removeLine],
  );

  // ---------------------------------------------------------------- add / replace lines
  const addGLLine = () => {
    if (isReadonly) return;
    setGlModalOpen(true);
  };

  /** Lines for the picked items: one request for warehouse + VAT of all of them. */
  const buildItemLines = async (items: ItemLookupRecord[]): Promise<SalesReturnLineUI[]> => {
    const { vatBusinessGroupId: business, customerId } = contextRef.current;
    type Defaults = { warehouse: { id: string; code: string; name: string } | null; vat_percent: number };
    let defaults: Record<string, Defaults> = {};
    try {
      const res = await fetch("/api/sales/sales-orders/item-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerId,
          vat_business_group_id: business,
          items: items.map((item) => ({ item_id: item.id, vat_product_group_id: item.vat_product_group_id || null })),
        }),
      });
      if (res.ok) defaults = ((await res.json()) as { data?: Record<string, Defaults> }).data ?? {};
    } catch (error) {
      console.error("Failed to load the item defaults:", error);
    }

    return items.map((item) => {
      const d = defaults[item.id];
      return calculateCnLine({
        ...createEmptyLine("ITEM"),
        line_type: "ITEM",
        item_id: item.id,
        item_code: item.item_code,
        item_name: item.name,
        description: item.description || item.name,
        // Credit notes use the item's sales price (as before)
        unit_price: Number(item.standard_sales_price || 0),
        uom_id: item.base_uom_id,
        uom_name: item.base_uom_name,
        vat_percent: Number(d?.vat_percent || 0),
        vat_business_posting_group_id: business,
        vat_product_posting_group_id: item.vat_product_group_id || "",
        warehouse_id: d?.warehouse?.id,
        warehouse_code: d?.warehouse?.code,
        warehouse_name: d?.warehouse?.name,
        returned_quantity: 0,
      });
    });
  };

  const handleMultipleItemSelect = async (items: ItemLookupRecord[]) => {
    const target = itemIndex;
    setItemModalOpen(false);
    setItemIndex(null);
    if (!items.length) return;
    try {
      const built = await buildItemLines(target !== null ? [items[0]] : items);
      if (target !== null) {
        // Replace the row's item (keeping the row's place and key)
        const targetKey = cnLineKey(linesRef.current[target], target);
        setLines((prev) =>
          prev.map((line, idx) =>
            cnLineKey(line, idx) !== targetKey ? line : { ...built[0], id: line.id, _key: line._key, _stableKey: line._stableKey },
          ),
        );
      } else {
        setLines((previousLines) => [...previousLines, ...built]);
      }
    } catch (error) {
      console.error("Failed to add selected items:", error);
    }
  };

  const handleMultipleGLSelect = (accounts: GLAccountLookupRecord[]) => {
    const target = glIndex;
    setGlModalOpen(false);
    setGlIndex(null);
    if (!accounts.length) return;

    if (target !== null) {
      // Single row GL selection/replacement
      const account = accounts[0];
      setLines((previousLines) =>
        previousLines.map((line, idx) =>
          idx !== target
            ? line
            : calculateCnLine({
                ...line,
                gl_account_id: account.id,
                account_code: account.code,
                account_name: account.name,
                description: account.name,
              }),
        ),
      );
    } else {
      const newLines = accounts.map((account) =>
        calculateCnLine({
          ...createEmptyLine("GL_ACCOUNT"),
          line_type: "GL_ACCOUNT",
          gl_account_id: account.id,
          account_code: account.code,
          account_name: account.name,
          description: account.name,
        }),
      );
      setLines((previousLines) => [...previousLines, ...newLines]);
    }
  };

  /** Links (or with null, unlinks) an energy site on the line with this stable key. */
  const setLineSite = (lineKey: string | null, site: EnergySiteLookupRecord | null) => {
    if (!lineKey) return;
    setLines((prev) =>
      prev.map((line, idx) =>
        cnLineKey(line, idx) !== lineKey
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

  const handleSaveAllocations = (allocationsData: ReturnAllocationRecord[]) => {
    if (!activeAllocationLineId) return;

    setLines((prev) =>
      prev.map((line, index) => {
        if (cnLineKey(line, index) !== activeAllocationLineId) return line;

        const totalAllocated = allocationsData.reduce((sum, a) => sum + Number(a.quantity || 0), 0);
        const lineQty = Number(line.quantity || 0);

        return {
          ...line,
          allocations: allocationsData,
          initialAllocations: allocationsData,
          is_allocated: lineQty > 0 && Math.abs(totalAllocated - lineQty) < 0.000001,
        };
      }),
    );

    setIsAllocationModalOpen(false);
    setActiveAllocationLineId(null);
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
              Credit Note Lines
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lines.length} line{lines.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* <Button
            type="button"
            onClick={addItemLine}
            variant="add_line"
            disabled={isReadonly}
          >
            Select Item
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
              <th className="p-2 w-[150px] overflow-hidden">Warehouse</th>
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
                <td colSpan={15} className="p-10 text-center text-slate-500">
                  <Icon icon="tabler:receipt-off" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                  No lines added yet. Pick a sales invoice or use Add G/L to start.
                </td>
              </tr>
            )}

            {lines.map((line, index) => {
              const key = cnLineKey(line, index);
              return (
                <SalesReturnLineRow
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

      <ItemLookupModal
        open={itemModalOpen}
        onClose={() => {
          setItemModalOpen(false);
          setItemIndex(null);
        }}
        multiple={itemIndex === null}
        onSelect={(item) => handleMultipleItemSelect([item])}
        onSelectMultiple={handleMultipleItemSelect}
      />

      <GLAccountLookupModal
        open={glModalOpen}
        onClose={() => {
          setGlModalOpen(false);
          setGlIndex(null);
        }}
        multiple={glIndex === null}
        onSelect={(account) => handleMultipleGLSelect([account])}
        onSelectMultiple={handleMultipleGLSelect}
      />

      <EnergySiteLookupModal
        open={Boolean(siteLineKey)}
        onClose={() => setSiteLineKey(null)}
        selectedId={
          siteLineKey
            ? lines.find((l, i) => cnLineKey(l, i) === siteLineKey)?.energy_site_id ?? null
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
                : calculateCnLine({
                    ...line,
                    warehouse_id: warehouse.id,
                    warehouse_code: warehouse.code,
                    warehouse_name: warehouse.name,
                    // Return allocations point to stock of the old warehouse: pick again
                    allocations: [],
                    initialAllocations: [],
                  }),
            ),
          );
          setWarehouseIndex(null);
        }}
      />

      {isAllocationModalOpen && activeAllocationLine && (
        <SalesReturn_StockAllocationModal
          key={`return-allocation-${activeAllocationLineId}`}
          open={isAllocationModalOpen}
          isReadonly={isReadonly}
          onClose={() => {
            setIsAllocationModalOpen(false);
            setActiveAllocationLineId(null);
          }}
          targetQuantity={Number(activeAllocationLine.quantity || 0)}
          maxAllowedQuantity={
            activeAllocationLine.max_invoice_qty ??
            Number(activeAllocationLine.quantity || 0)
          }
          itemId={activeAllocationLine.item_id || ""}
          itemCode={activeAllocationLine.item_code || ""}
          itemName={activeAllocationLine.item_name || ""}
          warehouseId={activeAllocationLine.warehouse_id || ""}
          warehouseName={activeAllocationLine.warehouse_name || ""}
          uomName={activeAllocationLine.uom_name || ""}
          originalInvoiceAllocations={
            activeAllocationLine.original_invoice_allocations || []
          }
          initialAllocations={
            activeAllocationLine.allocations ||
            activeAllocationLine.initialAllocations ||
            []
          }
          onSave={handleSaveAllocations}
          salesInvoiceId={salesReturn.sales_invoice_id}
          salesInvoiceLineId={activeAllocationLine.sales_invoice_line_id}
          creditNoteId={salesReturn.id}
        />
      )}
    </div>
  );
}

export default memo(SalesReturnLines);
