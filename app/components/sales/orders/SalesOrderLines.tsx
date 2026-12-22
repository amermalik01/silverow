// /app/components/sales/orders/SalesOrderLines.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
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
import NumericTextInput from "@/components/ui/NumericTextInput";
import ExpectedRebateHint from "@/app/components/shared/ExpectedRebateHint";

type VatPostingOption = {
  id: string;
  code: string;
  description?: string;
  vat_percent: number;
  vat_product_group_id?: string;
};

type Props = {
  lines: SalesOrderLineUI[];
  setLines: React.Dispatch<React.SetStateAction<SalesOrderLineUI[]>>;
  isReadonly?: boolean;
  salesOrder: Partial<SalesOrder>;
  refreshLines?: () => Promise<void>;
};

export default function SalesOrderLines({
  lines,
  setLines,
  isReadonly = false,
  salesOrder,
  refreshLines,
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
  const [activeAllocationLineId, setActiveAllocationLineId] = useState<
    string | null
  >(null);

  const linesWithKeys = useMemo(() => {
    return lines.map((line, idx) => ({
      ...line,
      _stableKey: line.id || line._key || `temp-line-${idx}`,
    }));
  }, [lines]);

  const activeAllocationLine = useMemo(() => {
    if (!activeAllocationLineId) return null;
    return (
      linesWithKeys.find(
        (line) => line._stableKey === activeAllocationLineId,
      ) || null
    );
  }, [activeAllocationLineId, linesWithKeys]);

  const createEmptyLine = (
    lineType: "ITEM" | "GL_ACCOUNT" | "COMMENT",
  ): SalesOrderLineUI => ({
    // _key: temp-sales-${Date.now()}-${Math.random() .toString(36) .slice(2)},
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
  });

  const calculateLine = (line: Partial<SalesOrderLineUI>): SalesOrderLineUI => {
    const qty = Number(line.quantity || 0);
    const price = Number(line.unit_price || 0);
    const original = qty * price;

    let discountAmount = 0;
    if (line.discount_type === "PERCENT") {
      discountAmount = original * (Number(line.discount_value || 0) / 100);
    } else {
      discountAmount = Number(line.discount_value || 0);
    }

    discountAmount = Math.min(
      Math.max(discountAmount, 0),
      Math.max(original, 0),
    );

    const net = Math.max(original - discountAmount, 0);
    const vat = net * (Number(line.vat_percent || 0) / 100);
    const gross = net + vat;

    const currentAllocations =
      line.allocations || line.initialAllocations || [];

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

      is_allocated: qty > 0 && totalAllocated === qty,
    };
  };

  const addItemLine = () => {
    if (isReadonly) return;
    setItemModalOpen(true);
  };

  const addGLLine = () => {
    if (isReadonly) return;
    setGlModalOpen(true);
  };

  const buildItemLine = async (
    item: ItemLookupRecord,
  ): Promise<SalesOrderLineUI> => {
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

        defaultWarehouse = warehouseData.data || null;
      }
    } catch (error) {
      console.error("Failed to fetch default warehouse:", error);
    }

    // Fetch Dynamic Price Offer
    let resolvedUnitPrice = Number(item.standard_sales_price || 0);
    try {
      const customerId = salesOrder.customer_id || "";
      const postingDate =
        salesOrder.posting_date || new Date().toISOString().split("T")[0];
      const priceRes = await fetch(
        `/api/sales/sales-orders/resolve-price?customer_id=${customerId}&item_id=${item.id}&posting_date=${postingDate}&quantity=1`,
      );
      if (priceRes.ok) {
        const priceData = await priceRes.json();
        if (priceData.unit_price !== undefined) {
          resolvedUnitPrice = Number(priceData.unit_price);
        }
      }
    } catch (err) {
      console.error("Failed to resolve dynamic price offer:", err);
    }

    const vatBusinessGroupId = salesOrder.vat_business_posting_group_id || "";
    const vatProductGroupId = item.vat_product_group_id || "";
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
      } catch (error) {
        console.error("Error resolving VAT posting setup rate:", error);
      }
    }

    return calculateLine({
      ...createEmptyLine("ITEM"),

      line_type: "ITEM",

      item_id: item.id,
      item_code: item.item_code,
      item_name: item.name,

      description: item.description || item.name,
      unit_price: resolvedUnitPrice,
      // unit_price: Number(item.standard_sales_price || 0),

      uom_id: item.base_uom_id,
      uom_name: item.base_uom_name,

      vat_percent: calculatedVatPercent,
      vat_business_posting_group_id: vatBusinessGroupId,
      vat_product_posting_group_id: vatProductGroupId,

      warehouse_id: defaultWarehouse?.id,
      warehouse_code: defaultWarehouse?.code,
      warehouse_name: defaultWarehouse?.name,

      quantity_reserved: 0,
      quantity_shipped: 0,
      quantity_invoiced: 0,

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

      setLines((previousLines) => [...previousLines, ...newLines]);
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

    setLines((previousLines) => [...previousLines, ...newLines]);
    setGlModalOpen(false);
  };

  useEffect(() => {
    async function loadVatOptions() {
      try {
        const busGroupParam = salesOrder?.vat_business_posting_group_id
          ? `?vat_business_group_id=${salesOrder.vat_business_posting_group_id}`
          : "";

        const response = await fetch(`/api/lookups/vat-rates${busGroupParam}`);

        if (response.ok) {
          const json = await response.json();
          setVatOptions(json.data || []);
        } else {
          setVatOptions([]);
        }
      } catch (error) {
        console.error("Failed to load VAT options:", error);
        setVatOptions([]);
      }
    }

    loadVatOptions();
  }, [salesOrder?.vat_business_posting_group_id]);

  const handleVatChange = (index: number, selectedVatOptionId: string) => {
    const selectedOption = vatOptions.find(
      (option) => option.id === selectedVatOptionId,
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
    if (isReadonly) return;
    setLines(lines.filter((_, lineIndex) => lineIndex !== index));
  };

  // 2. Add an effect to re-fetch/update prices when customer_id or posting_date changes
  useEffect(() => {
    async function updateLinesPricing() {
      if (!salesOrder?.customer_id && !salesOrder?.posting_date) return;

      const updatedLines = await Promise.all(
        lines.map(async (line) => {
          if (line.line_type !== "ITEM" || !line.item_id) return line;

          try {
            const customerId = salesOrder.customer_id || "";
            const postingDate =
              salesOrder.posting_date || new Date().toISOString().split("T")[0];
            const qty = Number(line.quantity || 1);

            const res = await fetch(
              `/api/sales/sales-orders/resolve-price?customer_id=${customerId}&item_id=${line.item_id}&posting_date=${postingDate}&quantity=${qty}`,
            );

            if (res.ok) {
              const data = await res.json();
              if (data.unit_price !== undefined) {
                return {
                  ...line,
                  unit_price: Number(data.unit_price),
                };
              }
            }
          } catch (err) {
            console.error(
              "Failed to update line price on posting date/customer change:",
              err,
            );
          }
          return line;
        }),
      );

      setLines(updatedLines.map((l) => calculateLine(l)));
    }

    updateLinesPricing();
  }, [salesOrder?.customer_id, salesOrder?.posting_date]);

  // 3. Also update unit price dynamically if line quantity changes (triggers volume discount checks)
  const updateLine = async <K extends keyof SalesOrderLineUI>(
    index: number,
    field: K,
    value: SalesOrderLineUI[K],
  ) => {
    const updated = [...lines];
    const targetLine = {
      ...updated[index],
      [field]: value,
    };

    if (
      field === "quantity" &&
      targetLine.line_type === "ITEM" &&
      targetLine.item_id
    ) {
      targetLine.allocations = [];
      targetLine.initialAllocations = [];
      targetLine.is_allocated = false;

      // Re-resolve price based on new quantity threshold (Volume Discounts)
      try {
        const customerId = salesOrder.customer_id || "";
        const postingDate =
          salesOrder.posting_date || new Date().toISOString().split("T")[0];
        const res = await fetch(
          `/api/sales/sales-orders/resolve-price?customer_id=${customerId}&item_id=${targetLine.item_id}&posting_date=${postingDate}&quantity=${Number(value || 1)}`,
        );
        if (res.ok) {
          const data = await res.json();
          if (data.unit_price !== undefined) {
            targetLine.unit_price = Number(data.unit_price);
          }
        }
      } catch (err) {
        console.error("Failed to re-resolve volume discount price:", err);
      }
    }

    updated[index] = calculateLine(targetLine);
    setLines(updated);
  };

  // const updateLine = <K extends keyof SalesOrderLineUI>(
  //   index: number,
  //   field: K,
  //   value: SalesOrderLineUI[K],
  // ) => {
  //   const updated = [...lines];

  //   const targetLine = {
  //     ...updated[index],
  //     [field]: value,
  //   };

  //   if (field === "quantity") {
  //     targetLine.allocations = [];
  //     targetLine.initialAllocations = [];
  //     targetLine.is_allocated = false;
  //   }

  //   updated[index] = calculateLine(targetLine);
  //   setLines(updated);
  // };

  const handleOpenAllocationModal = (lineKey: string) => {
    setActiveAllocationLineId(lineKey);
    setIsAllocationModalOpen(true);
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

  const handleSaveAllocations = (
    allocationsData: SO_StockAllocationRecord[],
  ) => {
    if (!activeAllocationLineId) return;

    setLines((previousLines) =>
      previousLines.map((line, index) => {
        const lineKey = line.id || line._key || `temp-line-${index}`;

        if (lineKey !== activeAllocationLineId) {
          return line;
        }

        return calculateLine({
          ...line,
          allocations: allocationsData,
          initialAllocations: allocationsData,
        });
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
              Sales Order Lines
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {linesWithKeys.length} line{linesWithKeys.length === 1 ? "" : "s"}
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
              const shippedQty = Number(line.quantity_shipped || 0);
              const invoicedQty = Number(line.quantity_invoiced || 0);
              const isLineFulfilled = shippedQty > 0;
              const isLineDisabled = isReadonly || isLineFulfilled;
              const displayUnitPrice = Number(line.unit_price || 0);
              const displayDiscountValue = Number(line.discount_value || 0);
              const displayOriginalAmount = Number(
                line.original_amount || displayQty * displayUnitPrice,
              );
              const displayDiscountAmount = Number(line.discount_amount || 0);
              const displayNetAmount = Number(line.net_amount || 0);
              const displayVATAmount = Number(line.vat_amount || 0);
              const displayGrossAmount = Number(line.gross_amount || 0);
              const displayVatPercent = Number(line.vat_percent || 0);

              const currentAllocations =
                line.allocations || line.initialAllocations || [];
              const totalAllocated = currentAllocations.reduce(
                (sum, allocation) => sum + Number(allocation.quantity || 0),
                0,
              );
              const isFullyAllocated =
                displayQty > 0 && totalAllocated === displayQty;
              const isPartiallyAllocated =
                totalAllocated > 0 && totalAllocated < displayQty;
              const isAllocationDisabled =
                line.line_type !== "ITEM" ||
                !line.item_id ||
                !line.warehouse_id ||
                displayQty <= 0;

              return (
                <tr
                  key={line._stableKey}
                  className={`transition-colors ${
                    isLineFulfilled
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
                      onChange={(event) =>
                        updateLine(index, "description", event.target.value)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <NumericTextInput
                      value={displayQty}
                      allowDecimals={false}
                      disabled={isLineDisabled || line.line_type === "COMMENT"}
                      onChange={(value) => updateLine(index, "quantity", value)}
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] text-right disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <div className="p-1 text-gray-500 text-[11px]">
                      {line.uom_name || "-"}
                    </div>
                  </td>

                  <td className="p-2">
                    {line.line_type === "ITEM" && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          disabled={isLineDisabled}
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

                              {line.reserved_quantity !== undefined &&
                                Number(line.reserved_quantity || 0) > 0 &&
                                ` - (${Number(line.reserved_quantity)})`}
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </td>

                  <td className="p-2">
                    <NumericTextInput
                      value={displayUnitPrice}
                      allowDecimals={true}
                      decimalScale={2}
                      disabled={isLineDisabled}
                      onChange={(value) =>
                        updateLine(index, "unit_price", value)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-right text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <select
                      value={line.discount_type || "PERCENT"}
                      disabled={isLineDisabled}
                      onChange={(event) =>
                        handleDiscountTypeChange(index, event.target.value)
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
                      onChange={(value) =>
                        updateLine(index, "discount_value", value)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] text-right disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    />
                  </td>

                  <td className="p-2">
                    <select
                      value={
                        vatOptions.find(
                          (option) =>
                            option.vat_product_group_id ===
                              line.vat_product_posting_group_id ||
                            option.id === line.vat_product_posting_group_id ||
                            option.vat_percent === displayVatPercent,
                        )?.id || ""
                      }
                      disabled={isLineDisabled || line.line_type === "COMMENT"}
                      onChange={(e) => handleVatChange(index, e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 p-1.5 text-[11px] dark:text-slate-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
                    >
                      <option value="">0% (Exempt/Zero)</option>
                      {vatOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.code} ({option.vat_percent}
                          %)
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
                    {displayNetAmount.toFixed(2)}
                    {line.line_type === "ITEM" && line.item_id && (
                      <div>
                        <ExpectedRebateHint
                          partyId={salesOrder.customer_id}
                          rebateType="SALES"
                          itemId={line.item_id}
                          uomId={line.uom_id ?? null}
                          quantity={displayQty}
                          netAmount={displayNetAmount}
                          currencyId={salesOrder.currency_id ?? null}
                          postingDate={salesOrder.posting_date || salesOrder.order_date}
                        />
                      </div>
                    )}
                  </td>
                  <td className="p-2 text-right font-mono font-semibold text-[11px] text-emerald-800 dark:text-emerald-300">
                    {displayVATAmount.toFixed(2)}
                  </td>
                  {/* <td className="p-2 text-right font-mono font-semibold text-[11px] text-emerald-800 dark:text-emerald-300">
                    {displayGrossAmount.toFixed(2)}
                  </td> */}
                  <td className="p-2 text-center">
                    {/*  || isLineDisabled */}
                    <div className="flex items-center justify-center gap-2">
                      {line.line_type === "ITEM" ? (
                        <button
                          type="button"
                          disabled={isAllocationDisabled}
                          onClick={() => {
                            setActiveAllocationLineId(line._stableKey || null);
                            setIsAllocationModalOpen(true);
                          }}
                          className={`flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 ${
                            isLineFulfilled
                              ? "text-amber-500"
                              : isFullyAllocated || line.is_allocated
                                ? "text-emerald-500"
                                : isPartiallyAllocated
                                  ? "text-amber-500"
                                  : "text-indigo-500"
                          }`}
                          title={
                            isLineFulfilled
                              ? `Stock Shipped (${shippedQty}/${displayQty})`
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

                      {line.line_type !== "ITEM" && <div className="w-4 h-4" />}

                      {/* Energy site link: green once a site is linked */}
                      <button
                        type="button"
                        disabled={isReadonly && !line.energy_site_id}
                        onClick={() => {
                          if (isReadonly) return;
                          setSiteLineKey(line._stableKey || null);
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

                      {!isLineFulfilled ? (
                        <button
                          type="button"
                          disabled={isReadonly}
                          onClick={() => removeLine(index)}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
                          title="Remove line"
                        >
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      ) : (
                        <span
                          className="text-[10px] text-slate-400 italic cursor-help"
                          title={`Line locked because ${shippedQty} item(s) have already been shipped.`}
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
          if (warehouseIndex === null) {
            return;
          }

          const updated = [...lines];

          updated[warehouseIndex] = calculateLine({
            ...updated[warehouseIndex],

            warehouse_id: warehouse.id,
            warehouse_code: warehouse.code,
            warehouse_name: warehouse.name,

            allocations: undefined,
            initialAllocations: undefined,
            is_allocated: false,
          });

          setLines(updated);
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
        />
      )}
    </div>
  );
}

{
  /* {isAllocationModalOpen && activeAllocationLine && (
        <PO_StockAllocationModal
          key={`sales-allocation-row-${activeAllocationLine._stableKey}`}
          open={isAllocationModalOpen}
          isReadonly={
            isReadonly || Number(activeAllocationLine.quantity_shipped || 0) > 0
          }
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
          initialAllocations={(
            activeAllocationLine.allocations ||
            activeAllocationLine.initialAllocations ||
            []
          ).map((allocation) => ({
            location_id: String(allocation.location_id || ""),

            location_name: String(allocation.location_name || ""),

            date_received: String(allocation.date_received || ""),

            prod_date: String(allocation.prod_date || ""),

            expiry_date: String(allocation.expiry_date || ""),

            batch_no: String(allocation.batch_no || ""),

            serial_no: String(allocation.serial_no || ""),

            quantity: Number(allocation.quantity || 0),
          }))}
          onSave={(allocationsPayload) =>
            handleSaveAllocations(allocationsPayload)
          }
        />
      )} */
}
/* 
const totals = useMemo(() => {
    return lines.reduce(
      (accumulator, line) => {
        accumulator.original += Number(line.original_amount || 0);

        accumulator.discount += Number(line.discount_amount || 0);

        accumulator.net += Number(line.net_amount || 0);

        accumulator.vat += Number(line.vat_amount || 0);

        accumulator.gross += Number(line.gross_amount || 0);

        return accumulator;
      },
      {
        original: 0,
        discount: 0,
        net: 0,
        vat: 0,
        gross: 0,
      },
    );
  }, [lines]);
  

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

      uom_id: undefined,
      uom_name: undefined,

      allocations: [],
      initialAllocations: [],

      is_allocated: false,

      quantity: type === "COMMENT" ? 0 : Number(updated[index].quantity || 1),

      unit_price:
        type === "COMMENT" ? 0 : Number(updated[index].unit_price || 0),

      discount_value:
        type === "COMMENT" ? 0 : Number(updated[index].discount_value || 0),

      vat_percent:
        type === "COMMENT" ? 0 : Number(updated[index].vat_percent || 0),
    });

    setLines(updated);
  };
*/

/* const handleSaveAllocations = (
    allocationsData: SO_StockAllocationRecord[],
  ) => {
    if (!activeAllocationLineId) {
      return;
    }
    setLines((previousLines) =>
      previousLines.map((line, index) => {
        const lineKey = line.id || line._key || `temp-sales-line-${index}`;

        if (lineKey !== activeAllocationLineId) {
          return line;
        }

        const totalAllocated = allocationsData.reduce(
          (sum, allocation) => sum + Number(allocation.quantity || 0),
          0,
        );

        const lineQty = Number(line.quantity || 0);

        return {
          ...line,

          allocations: allocationsData,

          initialAllocations: allocationsData,

          is_allocated: lineQty > 0 && totalAllocated === lineQty,
        };
      }),
    );

    setIsAllocationModalOpen(false);

    setActiveAllocationLineId(null);
  }; */
