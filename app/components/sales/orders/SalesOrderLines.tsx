// /app/components/sales/orders/SalesOrderLines.tsx
//
// Sales Order lines table.
//
// Performance notes:
//  - Saved prices are never re-priced when an order is opened. Lines are re-priced only when
//    the user changes the customer / posting date (the form bumps `repriceToken`), in ONE
//    batched request, and never for lines that shipped anything or in a read-only order.
//  - Typing a quantity updates the line at once; the volume price for the new quantity is
//    fetched once typing pauses (300 ms) and applied only if the quantity is still the same.
//  - Adding items takes one request for all selected items (warehouse, price and VAT).
//  - VAT rates are cached; each row is memoised and updated by key (functional updates).

"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";

import { SalesOrder, SalesOrderLineUI } from "@/types/sales-order";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";

import GLAccountLookupModal, {
  GLAccountLookupRecord,
} from "@/app/components/shared/modals/GLAccountLookupModal";

import WarehouseLookupModal, {
  WarehouseLookupRecord,
} from "@/app/components/shared/modals/WarehouseLookupModal";

import SO_StockAllocationModal, {
  SO_StockAllocationRecord,
} from "@/app/components/shared/modals/SO_StockAllocationModal";

import EnergySiteLookupModal, {
  EnergySiteLookupRecord,
} from "@/app/components/shared/modals/EnergySiteLookupModal";

import SalesOrderLineRow, {
  soLineKey,
  type SoLineRowActions,
  type VatPostingOption,
} from "./SalesOrderLineRow";
import { cachedJson } from "@/app/components/purchases/purchase-orders/utils/poCache";

type Props = {
  lines: SalesOrderLineUI[];
  setLines: React.Dispatch<React.SetStateAction<SalesOrderLineUI[]>>;
  isReadonly?: boolean;
  /** Only the header fields the lines use (memoise it in the form). */
  salesOrder: Partial<SalesOrder>;
  /** Bumped by the form when the user changes the customer or posting date. */
  repriceToken?: number;
  refreshLines?: () => Promise<void>;
};

type PriceLine = { key: string; item_id: string; quantity: number };

const QTY_PRICE_DELAY_MS = 300;
const today = () => new Date().toISOString().split("T")[0];
const newLineKey = () => `tmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const hasShipped = (line: SalesOrderLineUI) => Number(line.quantity_shipped || 0) > 0;

/** Amounts of a line from its quantity, price, discount and VAT (allocations kept). */
export function calculateSoLine(line: Partial<SalesOrderLineUI>): SalesOrderLineUI {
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

  const currentAllocations = line.allocations || line.initialAllocations || [];

  const totalAllocated = currentAllocations.reduce(
    (sum, allocation) => sum + Number(allocation.quantity || 0),
    0,
  );

  return {
    ...(line as SalesOrderLineUI),

    original_amount: original,
    discount_amount: discountAmount,
    net_amount: net,
    vat_amount: vat,
    gross_amount: gross,

    line_amount: net,
    line_total: gross,

    allocations: currentAllocations,
    initialAllocations: line.initialAllocations || currentAllocations,

    is_allocated: qty > 0 && Math.abs(totalAllocated - qty) < 0.000001,
  };
}

function createEmptyLine(lineType: "ITEM" | "GL_ACCOUNT" | "COMMENT"): SalesOrderLineUI {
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

    quantity_reserved: 0,
    quantity_shipped: 0,
    quantity_invoiced: 0,

    is_allocated: false,
    allocations: [],
    initialAllocations: [],
  } as SalesOrderLineUI;
}

/** Unit price per line key, one request for all lines. */
async function fetchPrices(
  customerId: string | undefined,
  postingDate: string | undefined,
  lines: PriceLine[],
): Promise<Record<string, number>> {
  if (!lines.length) return {};
  const res = await fetch("/api/sales/sales-orders/resolve-price", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer_id: customerId || "", posting_date: postingDate || today(), lines }),
  });
  if (!res.ok) throw new Error(`Price request failed (${res.status})`);
  const json = (await res.json()) as { prices?: Record<string, number> };
  return json.prices ?? {};
}

function SalesOrderLines({
  lines,
  setLines,
  isReadonly = false,
  salesOrder,
  repriceToken = 0,
}: Props) {
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [glModalOpen, setGlModalOpen] = useState(false);

  // Row the item / G/L code button was clicked on (kept from the earlier version)
  const [, setItemIndex] = useState<number | null>(null);
  const [, setGlIndex] = useState<number | null>(null);

  const [warehouseIndex, setWarehouseIndex] = useState<number | null>(null);
  const [vatOptions, setVatOptions] = useState<VatPostingOption[]>([]);

  const [isAllocationModalOpen, setIsAllocationModalOpen] = useState(false);

  // Energy site link: the line (by stable key) whose site is being picked
  const [siteLineKey, setSiteLineKey] = useState<string | null>(null);
  const [activeAllocationLineId, setActiveAllocationLineId] = useState<string | null>(null);

  const customerId = salesOrder.customer_id || "";
  const postingDate = salesOrder.posting_date || salesOrder.order_date || "";
  const vatBusinessGroupId = salesOrder.vat_business_posting_group_id || "";

  // Latest values for the stable callbacks below
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const contextRef = useRef({ customerId, postingDate, vatBusinessGroupId, isReadonly });
  contextRef.current = { customerId, postingDate, vatBusinessGroupId, isReadonly };
  const vatOptionsRef = useRef(vatOptions);
  vatOptionsRef.current = vatOptions;

  const activeAllocationLine = useMemo(() => {
    if (!activeAllocationLineId) return null;
    return lines.find((line, i) => soLineKey(line, i) === activeAllocationLineId) || null;
  }, [activeAllocationLineId, lines]);

  // Stock the OTHER lines of this order hold (same item and warehouse), per source stock
  // row: the allocation modal takes it off what this line can reserve
  const reservedByOtherLines = useMemo(() => {
    const held: Record<string, number> = {};
    if (!activeAllocationLine) return held;
    lines.forEach((line, i) => {
      if (soLineKey(line, i) === activeAllocationLineId) return;
      if (line.item_id !== activeAllocationLine.item_id || line.warehouse_id !== activeAllocationLine.warehouse_id) return;
      for (const a of line.allocations || line.initialAllocations || []) {
        if (!a.source_allocation_id || a.is_shipped) continue;
        held[a.source_allocation_id] = (held[a.source_allocation_id] || 0) + Number(a.quantity || 0);
      }
    });
    return held;
  }, [activeAllocationLine, activeAllocationLineId, lines]);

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

  // ---------------------------------------------------------------- re-price on customer / posting date change
  const repriceSeq = useRef(0);
  useEffect(() => {
    if (!repriceToken || isReadonly) return;
    const targets: PriceLine[] = linesRef.current
      .map((line, idx) => ({ line, key: soLineKey(line, idx) }))
      .filter(({ line }) => line.line_type === "ITEM" && line.item_id && !hasShipped(line))
      .map(({ line, key }) => ({ key, item_id: String(line.item_id), quantity: Number(line.quantity || 1) }));
    if (!targets.length) return;

    const seq = ++repriceSeq.current;
    const requestedQty = new Map(targets.map((t) => [t.key, t.quantity]));
    const { customerId: cid, postingDate: date } = contextRef.current;

    fetchPrices(cid, date, targets)
      .then((prices) => {
        if (seq !== repriceSeq.current) return; // a newer change won
        setLines((prev) =>
          prev.map((line, idx) => {
            const key = soLineKey(line, idx);
            const price = prices[key];
            if (price === undefined || hasShipped(line) || line.line_type !== "ITEM") return line;
            // Quantity edited meanwhile: its own (debounced) price request handles it
            if (Number(line.quantity || 1) !== requestedQty.get(key)) return line;
            if (Number(line.unit_price || 0) === price) return line;
            return calculateSoLine({ ...line, unit_price: price });
          }),
        );
      })
      .catch((err) => console.error("Failed to re-price lines:", err));
  }, [repriceToken, isReadonly, setLines]);

  // ---------------------------------------------------------------- quantity → volume price (debounced)
  const qtyTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const qtySeq = useRef(new Map<string, number>());

  useEffect(() => {
    const timers = qtyTimers.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const scheduleQuantityPrice = useCallback(
    (key: string, itemId: string, quantity: number) => {
      const timers = qtyTimers.current;
      const pending = timers.get(key);
      if (pending) clearTimeout(pending);

      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          const seq = (qtySeq.current.get(key) ?? 0) + 1;
          qtySeq.current.set(key, seq);
          const { customerId: cid, postingDate: date } = contextRef.current;

          fetchPrices(cid, date, [{ key, item_id: itemId, quantity: quantity > 0 ? quantity : 1 }])
            .then((prices) => {
              if (qtySeq.current.get(key) !== seq) return;
              const price = prices[key];
              if (price === undefined) return;
              setLines((prev) =>
                prev.map((line, idx) => {
                  if (soLineKey(line, idx) !== key) return line;
                  if (Number(line.quantity || 0) !== quantity || hasShipped(line)) return line;
                  if (Number(line.unit_price || 0) === price) return line;
                  return calculateSoLine({ ...line, unit_price: price });
                }),
              );
            })
            .catch((err) => console.error("Failed to re-resolve volume discount price:", err));
        }, QTY_PRICE_DELAY_MS),
      );
    },
    [setLines],
  );

  // ---------------------------------------------------------------- row actions (stable)
  const updateLine = useCallback(
    <K extends keyof SalesOrderLineUI>(key: string, field: K, value: SalesOrderLineUI[K]) => {
      if (contextRef.current.isReadonly) return;
      setLines((prev) =>
        prev.map((line, idx) => {
          if (soLineKey(line, idx) !== key) return line;
          const target: SalesOrderLineUI = { ...line, [field]: value };
          if (field === "quantity" && target.line_type === "ITEM" && target.item_id) {
            // Reservations must match the quantity again
            target.allocations = [];
            target.initialAllocations = [];
            target.is_allocated = false;
          }
          return calculateSoLine(target);
        }),
      );

      if (field === "quantity") {
        const current = linesRef.current.find((l, i) => soLineKey(l, i) === key);
        if (current && current.line_type === "ITEM" && current.item_id && !hasShipped(current)) {
          scheduleQuantityPrice(key, String(current.item_id), Number(value || 0));
        }
      }
    },
    [setLines, scheduleQuantityPrice],
  );

  const changeVat = useCallback(
    (key: string, selectedVatOptionId: string) => {
      const selectedOption = vatOptionsRef.current.find((option) => option.id === selectedVatOptionId);
      const vatPercent = selectedOption ? Number(selectedOption.vat_percent || 0) : 0;
      const vatProductGroupId = selectedOption?.vat_product_group_id || selectedOption?.id || "";
      setLines((prev) =>
        prev.map((line, idx) =>
          soLineKey(line, idx) !== key
            ? line
            : calculateSoLine({ ...line, vat_percent: vatPercent, vat_product_posting_group_id: vatProductGroupId }),
        ),
      );
    },
    [setLines],
  );

  const removeLine = useCallback(
    (key: string) => {
      if (contextRef.current.isReadonly) return;
      const pending = qtyTimers.current.get(key);
      if (pending) clearTimeout(pending);
      qtyTimers.current.delete(key);
      setLines((prev) => prev.filter((line, idx) => soLineKey(line, idx) !== key));
    },
    [setLines],
  );

  const rowActions = useMemo<SoLineRowActions>(
    () => ({
      update: updateLine,
      changeVat,
      pickItem: (index) => setItemIndex(index),
      pickGl: (index) => setGlIndex(index),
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

  // ---------------------------------------------------------------- add lines
  const addItemLine = () => {
    if (isReadonly) return;
    setItemModalOpen(true);
  };

  const addGLLine = () => {
    if (isReadonly) return;
    setGlModalOpen(true);
  };

  const handleMultipleItemSelect = async (items: ItemLookupRecord[]) => {
    setItemModalOpen(false);
    if (!items.length) return;

    const { customerId: cid, postingDate: date, vatBusinessGroupId: business } = contextRef.current;
    type Defaults = {
      warehouse: { id: string; code: string; name: string } | null;
      unit_cost: number;
      vat_percent: number;
    };
    let defaults: Record<string, Defaults> = {};
    try {
      const res = await fetch("/api/sales/sales-orders/item-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: cid,
          posting_date: date || today(),
          vat_business_group_id: business,
          items: items.map((item) => ({ item_id: item.id, vat_product_group_id: item.vat_product_group_id || null })),
        }),
      });
      if (res.ok) defaults = ((await res.json()) as { data?: Record<string, Defaults> }).data ?? {};
    } catch (error) {
      console.error("Failed to load the item defaults:", error);
    }

    const newLines = items.map((item) => {
      const d = defaults[item.id];
      return calculateSoLine({
        ...createEmptyLine("ITEM"),

        line_type: "ITEM",

        item_id: item.id,
        item_code: item.item_code,
        item_name: item.name,

        description: item.description || item.name,
        // unit_cost here is the resolved sales price
        unit_price: d ? Number(d.unit_cost || 0) : Number(item.standard_sales_price || 0),

        uom_id: item.base_uom_id,
        uom_name: item.base_uom_name,

        vat_percent: d ? Number(d.vat_percent || 0) : 0,
        vat_business_posting_group_id: business,
        vat_product_posting_group_id: item.vat_product_group_id || "",

        warehouse_id: d?.warehouse?.id,
        warehouse_code: d?.warehouse?.code,
        warehouse_name: d?.warehouse?.name,

        allocations: [],
        initialAllocations: [],
        is_allocated: false,
      });
    });

    setLines((previousLines) => [...previousLines, ...newLines]);
  };

  const handleMultipleGLSelect = (accounts: GLAccountLookupRecord[]) => {
    setGlModalOpen(false);
    if (!accounts.length) return;
    const newLines = accounts.map((account) =>
      calculateSoLine({
        ...createEmptyLine("GL_ACCOUNT"),
        line_type: "GL_ACCOUNT",
        gl_account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        description: account.name,
      }),
    );

    setLines((previousLines) => [...previousLines, ...newLines]);
  };

  /** Links (or with null, unlinks) an energy site on the line with this stable key. */
  const setLineSite = (lineKey: string | null, site: EnergySiteLookupRecord | null) => {
    if (!lineKey) return;
    setLines((prev) =>
      prev.map((line, idx) =>
        soLineKey(line, idx) !== lineKey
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

  const handleSaveAllocations = (allocationsData: SO_StockAllocationRecord[]) => {
    if (!activeAllocationLineId) return;

    setLines((previousLines) =>
      previousLines.map((line, index) =>
        soLineKey(line, index) !== activeAllocationLineId
          ? line
          : calculateSoLine({
              ...line,
              allocations: allocationsData,
              initialAllocations: allocationsData,
            }),
      ),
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
              Sales Order Lines
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lines.length} line{lines.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addItemLine}
            disabled={isReadonly}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Icon icon="tabler:package" className="h-4 w-4" />
            Add Item
          </button>

          <button
            type="button"
            onClick={addGLLine}
            disabled={isReadonly}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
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
                <td colSpan={16} className="p-10 text-center text-slate-500">
                  <Icon icon="tabler:shopping-cart-off" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                  No lines added yet. Use Add Item or Add G/L to start.
                </td>
              </tr>
            )}

            {lines.map((line, index) => {
              const key = soLineKey(line, index);
              return (
                <SalesOrderLineRow
                  key={key}
                  line={line}
                  index={index}
                  rowKey={key}
                  isReadonly={isReadonly}
                  vatOptions={vatOptions}
                  customerId={salesOrder.customer_id}
                  currencyId={salesOrder.currency_id ?? null}
                  postingDate={postingDate}
                  actions={rowActions}
                />
              );
            })}
          </tbody>
        </table>
      </div>

      <ItemLookupModal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        multiple={true}
        // onSelect={() => {}}
        onSelect={(item) => handleMultipleItemSelect([item])}
        onSelectMultiple={handleMultipleItemSelect}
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
            ? lines.find((l, i) => soLineKey(l, i) === siteLineKey)?.energy_site_id ?? null
            : null
        }
        onSelect={(site: EnergySiteLookupRecord) => setLineSite(siteLineKey, site)}
        onClear={() => setLineSite(siteLineKey, null)}
      />

      <WarehouseLookupModal
        open={warehouseIndex !== null}
        itemId={
          warehouseIndex !== null ? lines[warehouseIndex]?.item_id : undefined
        }
        onClose={() => setWarehouseIndex(null)}
        onSelect={(warehouse: WarehouseLookupRecord) => {
          if (warehouseIndex === null) return;
          const target = warehouseIndex;
          setLines((prev) =>
            prev.map((line, idx) =>
              idx !== target
                ? line
                : calculateSoLine({
                    ...line,
                    warehouse_id: warehouse.id,
                    warehouse_code: warehouse.code,
                    warehouse_name: warehouse.name,
                    allocations: [],
                    initialAllocations: [],
                    is_allocated: false,
                  }),
            ),
          );
          setWarehouseIndex(null);
        }}
      />

      {/* Stock Allocation Modal */}
      {activeAllocationLine && (
        <SO_StockAllocationModal
          open={isAllocationModalOpen}
          isReadonly={
            isReadonly || Number(activeAllocationLine.quantity_shipped || 0) > 0
          }
          onClose={() => {
            setIsAllocationModalOpen(false);
            setActiveAllocationLineId(null);
          }}
          onSave={handleSaveAllocations}
          targetQuantity={Number(activeAllocationLine.quantity || 0)}
          itemId={activeAllocationLine.item_id}
          itemCode={activeAllocationLine.item_code || ""}
          itemName={
            activeAllocationLine.item_name ||
            activeAllocationLine.description ||
            ""
          }
          warehouseId={activeAllocationLine.warehouse_id}
          warehouseName={
            activeAllocationLine.warehouse_name || "Default Warehouse"
          }
          uomName={activeAllocationLine.uom_name || "PCS"}
          initialAllocations={
            activeAllocationLine.allocations ||
            activeAllocationLine.initialAllocations ||
            []
          }
          salesOrderId={salesOrder.id}
          reservedByOtherLines={reservedByOtherLines}
        />
      )}
    </div>
  );
}

export default memo(SalesOrderLines);
