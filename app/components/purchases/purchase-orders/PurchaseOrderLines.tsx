// app/components/purchases/purchase-orders/PurchaseOrderLines.tsx

"use client";

import ExpectedRebateHint from "@/app/components/shared/ExpectedRebateHint";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderLineUI,
  PO_StockAllocationRecord,
} from "@/types/purchase-order";

import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";

import GLAccountLookupModal, {
  GLAccountLookupRecord,
} from "@/app/components/shared/modals/GLAccountLookupModal";

import WarehouseLookupModal, {
  WarehouseLookupRecord,
} from "@/app/components/shared/modals/WarehouseLookupModal";

import PO_StockAllocationModal from "@/app/components/shared/modals/PO_StockAllocationModal";
import EnergySiteLookupModal, {
  EnergySiteLookupRecord,
} from "@/app/components/shared/modals/EnergySiteLookupModal";
import NumericTextInput from "@/components/ui/NumericTextInput";

import {
  isLineFullyAllocated,
  isLineFullyReceived,
  getLineAllocations,
  type ItemTrackingType,
} from "./utils/purchaseOrder.stock-validation";

type VatPostingOption = {
  id: string;
  code: string;
  description?: string;
  vat_percent: number;
  vat_product_group_id?: string;
};

type Props = {
  lines: PurchaseOrderLineUI[];
  setLines: React.Dispatch<React.SetStateAction<PurchaseOrderLineUI[]>>;
  isReadonly?: boolean;

  purchaseOrder: Partial<PurchaseOrder>;
  refreshLines?: () => Promise<void>;

  onImportItems?: () => void;

  selectedReceiptLineIds?: string[];

  onReceiptLineSelectionChange?: (lineIds: string[]) => void;
};

export default function PurchaseOrderLines({
  lines,
  setLines,
  isReadonly = false,
  purchaseOrder,
  refreshLines,
  onImportItems,
  selectedReceiptLineIds = [],
  onReceiptLineSelectionChange,
}: Props) {
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [glModalOpen, setGlModalOpen] = useState(false);

  const [itemIndex, setItemIndex] = useState<number | null>(null);
  const [glIndex, setGlIndex] = useState<number | null>(null);

  const [warehouseIndex, setWarehouseIndex] = useState<number | null>(null);

  const [vatOptions, setVatOptions] = useState<VatPostingOption[]>([]);

  // const [isMigrationModalOpen, setIsMigrationModalOpen] = useState(false);
  const [isAllocationModalOpen, setIsAllocationModalOpen] = useState(false);

  // Energy site link: the line (by stable key) whose site is being picked
  const [siteLineKey, setSiteLineKey] = useState<string | null>(null);

  // FIX 1: Track active allocation target by stable unique key instead of raw index
  const [activeAllocationLineId, setActiveAllocationLineId] = useState<
    string | null
  >(null);

  // Ensure each line has a fallback stable key for unsaved rows
  const linesWithKeys = useMemo(() => {
    return lines.map((line, idx) => ({
      ...line,
      _stableKey: line.id || line._key || `temp-line-${idx}`,
    }));
  }, [lines]);

  const activeAllocationLine = useMemo(() => {
    if (!activeAllocationLineId) return null;
    return (
      linesWithKeys.find((l) => l._stableKey === activeAllocationLineId) || null
    );
  }, [activeAllocationLineId, linesWithKeys]);

  const createEmptyLine = (
    lineType: "ITEM" | "GL_ACCOUNT",
  ): PurchaseOrderLineUI => ({
    // _key: `temp-${Date.now()}-${Math.random()}`,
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
    received_quantity: 0,

    allocations: [],
    initialAllocations: [],
  });

  const addItemLine = () => {
    setItemModalOpen(true);
  };

  const addGLLine = () => {
    setGlModalOpen(true);
  };

  const toggleReceiptLine = (lineId: string, checked: boolean) => {
    const next = new Set(selectedReceiptLineIds);

    if (checked) {
      next.add(lineId);
    } else {
      next.delete(lineId);
    }

    onReceiptLineSelectionChange?.([...next]);
  };

  const buildItemLine = async (
    item: ItemLookupRecord,
  ): Promise<PurchaseOrderLineUI> => {
    // 1. Fetch Default Warehouse
    let defaultWarehouse: {
      id?: string;
      code?: string;
      name?: string;
    } | null = null;

    try {
      const warehouseResponse = await fetch(
        `/api/lookups/default-warehouse?item_id=${item.id}`,
      );

      if (warehouseResponse.ok) {
        const warehouseData = await warehouseResponse.json();
        defaultWarehouse = warehouseData.data;
      }
    } catch (err) {
      console.error("Failed to fetch default warehouse:", err);
    }

    // Fetch Dynamic Purchase Price Offer
    let resolvedUnitCost = Number(item.standard_cost || 0);
    try {
      const supplierId = purchaseOrder.supplier_id || "";
      const postingDate =
        purchaseOrder.invoice_date || new Date().toISOString().split("T")[0];
      const priceRes = await fetch(
        `/api/purchase-orders/resolve-price?supplier_id=${supplierId}&item_id=${item.id}&posting_date=${postingDate}&quantity=1`,
      );
      if (priceRes.ok) {
        const priceData = await priceRes.json();
        if (priceData.unit_cost !== undefined) {
          resolvedUnitCost = Number(priceData.unit_cost);
        }
      }
    } catch (err) {
      console.error("Failed to resolve dynamic purchase price offer:", err);
    }

    // 2. Resolve VAT Business Posting Group
    const vatBusinessGroupId = purchaseOrder.purchase_posting_group_id || "";

    // 3. Resolve VAT Product Posting Group
    const vatProductGroupId = item.vat_product_group_id || "";

    // 4. Resolve VAT percentage
    let calculatedVatPercent = 0;

    if (vatBusinessGroupId && vatProductGroupId) {
      try {
        const vatParams = new URLSearchParams({
          vat_business_group_id: vatBusinessGroupId,
          vat_product_group_id: vatProductGroupId,
        });

        const vatResponse = await fetch(
          `/api/lookups/vat-posting-setup?${vatParams.toString()}`,
        );

        if (vatResponse.ok) {
          const vatData = await vatResponse.json();

          calculatedVatPercent = Number(
            vatData.data?.vat_rate ?? vatData.data?.vat_percent ?? 0,
          );
        }
      } catch (err) {
        console.error("Error resolving VAT posting setup rate:", err);
      }
    }

    return calculateLine({
      ...createEmptyLine("ITEM"),

      line_type: "ITEM",

      item_id: item.id,
      item_code: item.item_code,
      item_name: item.name,

      description: item.description || item.name,

      // unit_cost: Number(item.standard_cost || 0),
      unit_cost: resolvedUnitCost,

      uom_id: item.base_uom_id,
      uom_name: item.base_uom_name,

      vat_percent: calculatedVatPercent,
      vat_business_posting_group_id: vatBusinessGroupId,
      vat_product_posting_group_id: vatProductGroupId,

      warehouse_id: defaultWarehouse?.id,
      warehouse_code: defaultWarehouse?.code,
      warehouse_name: defaultWarehouse?.name,

      allocations: [],
      initialAllocations: [],
      is_allocated: false,
    });
  };

  const handleMultipleItemSelect = async (items: ItemLookupRecord[]) => {
    if (!items.length) {
      setItemModalOpen(false);
      return;
    }

    try {
      const newLines = await Promise.all(
        items.map((item) => buildItemLine(item)),
      );

      setLines((prev) => [...prev, ...newLines]);

      setItemModalOpen(false);
    } catch (error) {
      console.error("Failed to add selected items:", error);
    }
  };

  const handleMultipleGLSelect = (accounts: GLAccountLookupRecord[]) => {
    if (!accounts.length) {
      setGlModalOpen(false);
      return;
    }

    const newLines = accounts.map((account) =>
      calculateLine({
        ...createEmptyLine("GL_ACCOUNT"),

        line_type: "GL_ACCOUNT",

        gl_account_id: account.id,
        account_code: account.code,
        account_name: account.name,

        description: account.name,
      }),
    );

    setLines((prev) => [...prev, ...newLines]);

    setGlModalOpen(false);
  };

  useEffect(() => {
    async function loadVatOptions() {
      try {
        const busGroupParam = purchaseOrder?.purchase_posting_group_id
          ? `?vat_business_group_id=${purchaseOrder.purchase_posting_group_id}`
          : "";

        const res = await fetch(`/api/lookups/vat-rates${busGroupParam}`);
        if (res.ok) {
          const json = await res.json();
          setVatOptions(json.data || []);
        }
      } catch (err) {
        console.error("Failed to load VAT options:", err);
      }
    }

    loadVatOptions();
  }, [purchaseOrder?.purchase_posting_group_id]);

  // FIX 2: Explicitly preserve allocations in calculateLine
  const calculateLine = (
    line: Partial<PurchaseOrderLineUI>,
  ): PurchaseOrderLineUI => {
    const qty = Number(line.quantity || 0);
    const price = Number(line.unit_cost || 0);
    const original = qty * price;
    let discountAmount = 0;

    if (line.discount_type === "PERCENT") {
      discountAmount = original * (Number(line.discount_value || 0) / 100);
    } else {
      discountAmount = Number(line.discount_value || 0);
    }

    const net = original - discountAmount;
    const vat = net * (Number(line.vat_percent || 0) / 100);
    const gross = net + vat;

    const currentAllocations =
      line.allocations || line.initialAllocations || [];
    const totalAllocated = currentAllocations.reduce(
      (sum, a) => sum + Number(a.quantity || 0),
      0,
    );

    return {
      ...(line as PurchaseOrderLineUI),
      original_amount: original,
      discount_amount: discountAmount,
      net_amount: net,
      vat_amount: vat,
      gross_amount: gross,
      allocations: currentAllocations,
      initialAllocations: line.initialAllocations || currentAllocations,
      // is_allocated: qty > 0 && totalAllocated === qty,
      is_allocated: qty > 0 && Math.abs(totalAllocated - qty) < 0.000001,
    };
  };

  const handleVatChange = (index: number, selectedVatOptionId: string) => {
    const selectedOption = vatOptions.find(
      (opt) => opt.id === selectedVatOptionId,
    );
    const updated = [...lines];

    const vatPercent = selectedOption
      ? Number(selectedOption.vat_percent || 0)
      : 0;
    const vatProductGroupId =
      selectedOption?.vat_product_group_id || selectedOption?.id || "";

    updated[index] = calculateLine({
      ...updated[index],
      vat_percent: vatPercent,
      vat_product_posting_group_id: vatProductGroupId,
    });

    setLines(updated);
  };

  const removeLine = (index: number) => {
    setLines(lines.filter((_, i) => i !== index));
  };

  useEffect(() => {
    async function updateLinesPricing() {
      if (!purchaseOrder?.supplier_id && !purchaseOrder?.invoice_date) return;

      const updatedLines = await Promise.all(
        lines.map(async (line) => {
          if (line.line_type !== "ITEM" || !line.item_id) return line;

          try {
            const supplierId = purchaseOrder.supplier_id || "";
            const postingDate =
              purchaseOrder.invoice_date ||
              new Date().toISOString().split("T")[0];
            const qty = Number(line.quantity || 1);

            const res = await fetch(
              `/api/purchase-orders/resolve-price?supplier_id=${supplierId}&item_id=${line.item_id}&posting_date=${postingDate}&quantity=${qty}`,
            );

            if (res.ok) {
              const data = await res.json();
              if (data.unit_cost !== undefined) {
                return {
                  ...line,
                  unit_cost: Number(data.unit_cost),
                };
              }
            }
          } catch (err) {
            console.error(
              "Failed to update line cost on supplier/posting date change:",
              err,
            );
          }
          return line;
        }),
      );

      setLines(updatedLines.map((l) => calculateLine(l)));
    }

    updateLinesPricing();
  }, [purchaseOrder?.supplier_id, purchaseOrder?.invoice_date]);

  // 3. Update unit cost dynamically if line quantity changes (triggers volume discount checks)
  const updateLine = async <K extends keyof PurchaseOrderLineUI>(
    index: number,
    field: K,
    value: PurchaseOrderLineUI[K],
  ) => {
    const updated = [...lines];
    const targetLine = { ...updated[index], [field]: value };

    if (field === "quantity") {
      targetLine.allocations = [];
      targetLine.initialAllocations = [];
      targetLine.is_allocated = false;

      if (targetLine.line_type === "ITEM" && targetLine.item_id) {
        try {
          const supplierId = purchaseOrder.supplier_id || "";
          const postingDate =
            purchaseOrder.invoice_date ||
            new Date().toISOString().split("T")[0];
          const res = await fetch(
            `/api/purchase-orders/resolve-price?supplier_id=${supplierId}&item_id=${targetLine.item_id}&posting_date=${postingDate}&quantity=${Number(value || 1)}`,
          );
          if (res.ok) {
            const data = await res.json();
            if (data.unit_cost !== undefined) {
              targetLine.unit_cost = Number(data.unit_cost);
            }
          }
        } catch (err) {
          console.error(
            "Failed to re-resolve purchase volume discount price:",
            err,
          );
        }
      }
    }

    updated[index] = calculateLine(targetLine);
    setLines(updated);
  };

  // const updateLine = <K extends keyof PurchaseOrderLineUI>(
  //   index: number,
  //   field: K,
  //   value: PurchaseOrderLineUI[K],
  // ) => {
  //   const updated = [...lines];
  //   const targetLine = { ...updated[index], [field]: value };

  //   // Reset allocations if quantity changes
  //   if (field === "quantity") {
  //     targetLine.allocations = [];
  //     targetLine.initialAllocations = [];
  //     targetLine.is_allocated = false;
  //   }

  //   updated[index] = calculateLine(targetLine);
  //   setLines(updated);
  // };

  const changeLineType = (
    index: number,
    type: "ITEM" | "GL_ACCOUNT" | "COMMENT",
  ) => {
    const updated = [...lines];

    updated[index] = calculateLine({
      ...updated[index],
      line_type: type,
      item_id: undefined,
      item_code: undefined,
      item_name: undefined,
      gl_account_id: undefined,
      account_code: undefined,
      account_name: undefined,
      warehouse_id: undefined,
      warehouse_code: undefined,
      warehouse_name: undefined,
      allocations: [],
      initialAllocations: [],
      is_allocated: false,
    });

    setLines(updated);
  };

  /** Links (or with null, unlinks) an energy site on the line with this stable key. */
  const setLineSite = (
    lineKey: string | null,
    site: EnergySiteLookupRecord | null,
  ) => {
    if (!lineKey) return;
    setLines((prev) =>
      prev.map((line, idx) => {
        // Same key as linesWithKeys
        const key = line.id || line._key || `temp-line-${idx}`;
        if (key !== lineKey) return line;
        return {
          ...line,
          energy_site_id: site?.id ?? null,
          energy_site_no: site?.site_no ?? null,
          energy_client_site_no: site?.client_site_no || null,
        };
      }),
    );
  };

  // FIX 3: Save allocations using stable line matching
  const handleSaveAllocations = (
    allocationsData: PO_StockAllocationRecord[],
  ) => {
    if (!activeAllocationLineId) return;

    setLines((prev) =>
      prev.map((line, index) => {
        const lineKey = line.id || line._key || `temp-line-${index}`;
        if (lineKey !== activeAllocationLineId) return line;

        const totalAllocated = allocationsData.reduce(
          (sum, a) => sum + Number(a.quantity || 0),
          0,
        );
        const lineQty = Number(line.quantity || 0);

        return {
          ...line,
          allocations: allocationsData,
          initialAllocations: allocationsData,
          // is_allocated: lineQty > 0 && totalAllocated === lineQty,
          is_allocated:
            lineQty > 0 && Math.abs(totalAllocated - lineQty) < 0.000001,
        };
      }),
    );

    setIsAllocationModalOpen(false);
    setActiveAllocationLineId(null);
  };

  const handleDiscountTypeChange = (index: number, value: string) => {
    updateLine(index, "discount_type", value as "PERCENT" | "FIXED");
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
              Purchase Order Lines
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {linesWithKeys.length} line{linesWithKeys.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onImportItems}
            disabled={isReadonly}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Icon icon="tabler:file-upload" className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            Import Items
          </button>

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
            {linesWithKeys.length === 0 && (
              <tr>
                <td colSpan={16} className="p-10 text-center text-slate-500">
                  <Icon icon="tabler:shopping-cart-off" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                  No lines added yet. Use Add Item or Add G/L to start.
                </td>
              </tr>
            )}

            {linesWithKeys.map((line, index) => {
              const displayQty = Number(line.quantity || 0);
              const receivedQty = Number(line.received_quantity || 0);
              const isStockReceived = receivedQty > 0;

              // const isFullyReceived =
              //   receivedQty >= displayQty && displayQty > 0;

              const isLineDisabled = isReadonly || isStockReceived;

              const displayUnitCost = Number(line.unit_cost || 0);
              const displayOriginalAmount = displayUnitCost * displayQty;
              const displayDiscountValue = Number(line.discount_value || 0);
              const displayDiscountAmount = Number(line.discount_amount || 0);
              const displayVATAmount = Number(line.vat_amount || 0);
              const displayVatPercent = Number(line.vat_percent || 0);

              // const displayAvailableStock =
              //   line.available_stock !== undefined
              //     ? Number(line.available_stock)
              //     : undefined;

              const isAllocationDisabled = !line.item_id || !line.warehouse_id;

              const currentAllocations =
                line.allocations || line.initialAllocations || [];
              const totalAllocated = currentAllocations.reduce(
                (sum, a) => sum + Number(a.quantity || 0),
                0,
              );
              const isFullyAllocated =
                displayQty > 0 && totalAllocated === displayQty;
              const isPartiallyAllocated =
                totalAllocated > 0 && totalAllocated < displayQty;

              return (
                <tr
                  // key={index}
                  key={line._stableKey}
                  className={`transition-colors ${
                    isStockReceived
                      ? "bg-amber-50/40 dark:bg-amber-950/10"
                      : index % 2 === 1
                        ? "bg-slate-50/60 hover:bg-emerald-50/60 dark:bg-slate-900/40 dark:hover:bg-emerald-950/20"
                        : "bg-white hover:bg-emerald-50/60 dark:bg-transparent dark:hover:bg-emerald-950/20"
                  }`}
                >
                  <td className="p-2">
                    <div className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${line.line_type === "ITEM" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"}`}>
                      {line.line_type === "ITEM" ? "Item" : "G/L"}
                    </div>
                  </td>

                  <td className="p-2">
                    {line.line_type === "ITEM" && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          disabled={isLineDisabled}
                          title={line.item_name}
                          onClick={() => setItemIndex(index)}
                          className="w-full truncate rounded-md border border-emerald-200 bg-emerald-50/60 px-2 py-1.5 text-left font-mono text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
                        >
                          {line.item_code || "Select Item"}
                        </button>
                      </div>
                    )}

                    {line.line_type === "GL_ACCOUNT" && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          title={line.account_name}
                          disabled={isLineDisabled}
                          onClick={() => setGlIndex(index)}
                          className="w-full truncate rounded-md border border-emerald-200 bg-emerald-50/60 px-2 py-1.5 text-left font-mono text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
                        >
                          {line.account_code || "Select GL"}
                        </button>
                      </div>
                    )}
                  </td>

                  <td className="p-2">
                    <input
                      type="text"
                      value={line.description || ""}
                      disabled={isLineDisabled}
                      onChange={(e) =>
                        updateLine(index, "description", e.target.value)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                      // rows={1}
                    />
                  </td>

                  <td className="p-2">
                    <NumericTextInput
                      value={displayQty}
                      allowDecimals={false}
                      disabled={isLineDisabled || line.line_type === "COMMENT"}
                      onChange={(val) => updateLine(index, "quantity", val)}
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] text-right disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <div className="p-1 text-gray-500">
                      {line.uom_name || "-"}
                    </div>
                  </td>

                  <td className="p-2">
                    {line.line_type === "ITEM" && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          disabled={isLineDisabled}
                          title={
                            line.warehouse_name &&
                            `${line.warehouse_code || ""} - ${line.warehouse_name}  - (${Number(line.reserved_quantity)})`
                          }
                          onClick={() => setWarehouseIndex(index)}
                          className="flex w-full rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 text-[11px] items-center justify-between gap-3 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                        >
                          {!line.warehouse_id && (
                            <span className="text-red-500 text-[11px]">
                              Warehouse required
                            </span>
                          )}

                          {line.warehouse_id && (
                            <span className="truncate text-left text-[11px]">
                              {line.warehouse_code || ""}
                              {line.warehouse_name &&
                                ` - ${line.warehouse_name}`}
                              {line.reserved_quantity &&
                                ` - (${Number(line.reserved_quantity)})`}
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="p-2">
                    <NumericTextInput
                      value={displayUnitCost}
                      allowDecimals={true}
                      decimalScale={2}
                      disabled={isLineDisabled}
                      onChange={(val) => updateLine(index, "unit_cost", val)}
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-right text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <select
                      value={line.discount_type || "PERCENT"}
                      disabled={isLineDisabled}
                      onChange={(e) =>
                        handleDiscountTypeChange(index, e.target.value)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 text-[11px] w-full disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    >
                      <option value="PERCENT">%</option>
                      <option value="FIXED">Fixed</option>
                    </select>
                  </td>

                  <td className="p-2">
                    <NumericTextInput
                      value={displayDiscountValue}
                      allowDecimals={true}
                      decimalScale={2}
                      disabled={isLineDisabled}
                      onChange={(val) =>
                        updateLine(index, "discount_value", val)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] text-right disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <select
                      value={
                        vatOptions.find(
                          (opt) =>
                            opt.vat_product_group_id ===
                              line.vat_product_posting_group_id ||
                            opt.id === line.vat_product_posting_group_id ||
                            opt.vat_percent === displayVatPercent,
                        )?.id || ""
                      }
                      disabled={isLineDisabled || line.line_type === "COMMENT"}
                      onChange={(e) => handleVatChange(index, e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 p-1.5 text-[11px] dark:text-slate-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    >
                      <option value="">0% (Exempt/Zero)</option>
                      {vatOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.code} ({opt.vat_percent}%)
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="p-2 text-right font-medium text-[11px]">
                    {displayOriginalAmount.toFixed(2)}
                  </td>

                  <td className="p-2 text-right font-medium text-[11px]">
                    {displayDiscountAmount.toFixed(2)}
                  </td>

                  <td className="p-2 text-right font-medium text-[11px]">
                    {Number(line.net_amount || 0).toFixed(2)}
                    {line.line_type === "ITEM" && line.item_id && (
                      <div>
                        <ExpectedRebateHint
                          partyId={purchaseOrder.supplier_id}
                          rebateType="PURCHASE"
                          itemId={line.item_id}
                          uomId={line.uom_id ?? null}
                          quantity={displayQty}
                          netAmount={Number(line.net_amount || 0)}
                          currencyId={purchaseOrder.currency_id ?? null}
                          postingDate={purchaseOrder.invoice_date}
                        />
                      </div>
                    )}
                  </td>

                  <td className="p-2 text-right font-mono font-semibold text-[11px] text-emerald-800 dark:text-emerald-300">
                    {Number(displayVATAmount || 0).toFixed(2)}
                  </td>

                  <td className="p-2 text-center">
                    <div className="flex items-center justify-center gap-2">
                      {line.line_type === "ITEM" ? (
                        <button
                          type="button"
                          disabled={isAllocationDisabled}
                          onClick={() => {
                            setActiveAllocationLineId(line._stableKey);
                            setIsAllocationModalOpen(true);
                          }}
                          className={`flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 ${
                            isStockReceived
                              ? "text-amber-500"
                              : isFullyAllocated || line.is_allocated
                                ? "text-emerald-500"
                                : isPartiallyAllocated
                                  ? "text-amber-500"
                                  : "text-indigo-500"
                          }`}
                          title={
                            isStockReceived
                              ? `Stock Received (${receivedQty}/${displayQty})`
                              : isFullyAllocated || line.is_allocated
                                ? "Allocated Stock (Complete)"
                                : isPartiallyAllocated
                                  ? `Partially Allocated (${totalAllocated}/${displayQty})`
                                  : "Not Allocated"
                          }
                        >
                          <Icon icon="tabler:box-seam" className="w-4 h-4" />
                        </button>
                      ) : (
                        <div className="w-4 h-4" />
                      )}

                      {/* Energy site link: green once a site is linked */}
                      <button
                        type="button"
                        disabled={isReadonly && !line.energy_site_id}
                        onClick={() => {
                          if (isReadonly) return;
                          setSiteLineKey(line._stableKey);
                        }}
                        className={`flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 ${
                          line.energy_site_id ? "text-emerald-500" : "text-slate-400"
                        } ${isReadonly ? "cursor-default" : ""}`}
                        title={
                          line.energy_site_id
                            ? `Energy Site: ${line.energy_site_no || "Linked"}${
                                line.energy_client_site_no ? ` (Client Site No. ${line.energy_client_site_no})` : ""
                              }${isReadonly ? "" : " · click to change"}`
                            : "Link an energy site"
                        }
                      >
                        <Icon icon="tabler:building-factory-2" className="h-4 w-4" />
                      </button>

                      {!isStockReceived ? (
                        <button
                          type="button"
                          disabled={isReadonly}
                          onClick={() => removeLine(index)}
                          title="Remove line"
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
                        >
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      ) : (
                        <span
                          className="text-[10px] text-slate-400 italic cursor-help"
                          title="Line locked because stock has been received against it."
                        >
                          -
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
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
            ? linesWithKeys.find((l) => l._stableKey === siteLineKey)?.energy_site_id ?? null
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

          const updated = [...lines];

          updated[warehouseIndex] = {
            ...updated[warehouseIndex],

            warehouse_id: warehouse.id,
            warehouse_code: warehouse.code,
            warehouse_name: warehouse.name,

            allocations: undefined,
            initialAllocations: undefined,
            is_allocated: false,
          };

          setLines(updated);
          setWarehouseIndex(null);
        }}
      />

      {isAllocationModalOpen && activeAllocationLine && (
        <PO_StockAllocationModal
          key={`allocation-row-${activeAllocationLine._stableKey}`}
          open={isAllocationModalOpen}
          isReadonly={isReadonly}
          onClose={() => {
            setIsAllocationModalOpen(false);
            setActiveAllocationLineId(null);
          }}
          targetQuantity={Number(activeAllocationLine.quantity || 0)}
          itemId={activeAllocationLine.item_id || ""}
          itemCode={activeAllocationLine.item_code || ""}
          itemName={activeAllocationLine.item_name || ""}
          warehouseId={activeAllocationLine.warehouse_id || ""}
          warehouseName={activeAllocationLine.warehouse_name || ""}
          uomName={activeAllocationLine.uom_name || ""}
          trackingType={activeAllocationLine.tracking_type ?? "NONE"}
          initialAllocations={(
            activeAllocationLine.allocations ||
            activeAllocationLine.initialAllocations ||
            []
          ).map((alloc) => ({
            location_id: String(alloc.location_id || ""),
            location_name: String(alloc.location_name || ""),
            date_received: String(alloc.date_received || ""),
            prod_date: String(alloc.prod_date || ""),
            expiry_date: String(alloc.expiry_date || ""),
            batch_no: String(alloc.batch_no || ""),
            bin_code: String(alloc.bin_code || ""),
            serial_no: String(alloc.serial_no || ""),
            quantity: Number(alloc.quantity || 0),
          }))}
          onSave={(allocationsPayload) =>
            handleSaveAllocations(allocationsPayload)
          }
        />
      )}
    </div>
  );
}

// className={`p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
//   // 🟡 YELLOW / AMBER = Stock Received
//   isStockReceived
//     ? "text-amber-500 ring-2 ring-amber-300 dark:ring-amber-900"
//     : // 🟢 GREEN = Allocated Stock (Fully allocated)
//       line.is_allocated
//       ? "text-emerald-500"
//       : // 🔴 RED = Partially Allocated (Not fully allocated yet)
//         "text-indigo-500"
// }`}
// title={
//   isStockReceived
//     ? `Stock Received (${receivedQty}/${displayQty}).`
//     : line.is_allocated
//       ? "Allocated Stock"
//       : "Partially Allocated"
// }
