// app/components/purchases/debit-notes/DebitNoteLines.tsx

"use client";

import { useEffect, useState } from "react"; //useMemo,
import { Icon } from "@iconify/react";
import { DebitNote, DebitNoteLine, DebitNoteLineUI } from "@/types/debit-note";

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

import NumericTextInput from "@/components/ui/NumericTextInput";

type VatPostingOption = {
  id: string;
  code: string;
  description?: string;
  vat_percent: number;
  vat_product_group_id?: string;
};

type Props = {
  lines: DebitNoteLineUI[];
  setLines: React.Dispatch<React.SetStateAction<DebitNoteLineUI[]>>;
  isReadonly?: boolean;

  debitNote: Partial<DebitNote>;
  refreshLines?: () => Promise<void>;
};

export default function DebitNoteLines({
  lines,
  setLines,
  isReadonly = false,
  debitNote,
  refreshLines,
}: Props) {
  const [itemIndex, setItemIndex] = useState<number | null>(null);
  const [glModalOpen, setGlModalOpen] = useState(false);

  const [glIndex, setGlIndex] = useState<number | null>(null);
  const [warehouseIndex, setWarehouseIndex] = useState<number | null>(null);

  const [vatOptions, setVatOptions] = useState<VatPostingOption[]>([]);

  const [isDeAllocModalOpen, setIsDeAllocModalOpen] = useState(false);

  // Energy site link: the line (by key) whose site is being picked
  const [siteLineKey, setSiteLineKey] = useState<string | null>(null);

  const [activeDeAllocationLineKey, setActiveDeAllocationLineKey] = useState<
    string | null
  >(null);

  const getLineKey = (line: DebitNoteLineUI): string | null => {
    return line._stableKey || line.id || null;
  };

  const activeDeAllocLine =
    lines.find((line) => getLineKey(line) === activeDeAllocationLineKey) ??
    null;

  const createEmptyLine = (
    lineType: "ITEM" | "GL_ACCOUNT",
  ): DebitNoteLineUI => ({
    _stableKey: `temp-line-${crypto.randomUUID()}`,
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
  });

  useEffect(() => {
    async function loadVatOptions() {
      try {
        const busGroupParam = debitNote?.purchase_posting_group_id
          ? `?vat_business_group_id=${debitNote.purchase_posting_group_id}`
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
  }, [debitNote?.purchase_posting_group_id]);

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

  const addEmptyItemLine = () => {
    setLines((prev) => [...prev, createEmptyLine("ITEM")]);
  };

  const addGLLine = () => {
    setGlModalOpen(true);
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

  const calculateLine = (line: Partial<DebitNoteLineUI>): DebitNoteLineUI => {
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
    // const totalAllocated = currentAllocations.reduce(
    //   (sum, a) => sum + Number(a.allocated_quantity || 0),
    //   0,
    // );

    const totalReturnQuantity = currentAllocations.reduce(
      (sum, a) => sum + Number(a.return_quantity || 0),
      0,
    );

    return {
      ...(line as DebitNoteLineUI),
      _stableKey: line._stableKey || `temp-line-${crypto.randomUUID()}`,
      original_amount: original,
      discount_amount: discountAmount,
      net_amount: net,
      vat_amount: vat,
      gross_amount: gross,
      allocations: currentAllocations,
      initialAllocations: line.initialAllocations || currentAllocations,
      is_allocated: qty > 0 && Math.abs(totalReturnQuantity - qty) < 0.000001,
      // is_allocated: qty > 0 && totalAllocated === qty,
    };
  };

  const updateLine = <K extends keyof DebitNoteLineUI>(
    index: number,
    field: K,
    value: DebitNoteLineUI[K],
  ) => {
    const updated = [...lines];
    const targetLine = { ...updated[index], [field]: value };

    // Reset allocations if quantity changes
    if (field === "quantity") {
      targetLine.allocations = [];
      targetLine.initialAllocations = [];
      targetLine.is_allocated = false;
    }

    updated[index] = calculateLine(targetLine);
    setLines(updated);
  };

  /** Links (or with null, unlinks) an energy site on the line with this key. */
  const setLineSite = (
    lineKey: string | null,
    site: EnergySiteLookupRecord | null,
  ) => {
    if (!lineKey) return;
    setLines((prev) =>
      prev.map((line) =>
        getLineKey(line) !== lineKey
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

  const handleSaveDeAllocations = (
    deAllocationsData: StockDeAllocationRecord[],
  ) => {
    if (!activeDeAllocationLineKey) return;

    setLines((prev) =>
      prev.map((line) => {
        // const key = line._stableKey || line.id;
        const key = getLineKey(line);

        if (key !== activeDeAllocationLineKey) {
          return line;
        }

        // const totalAllocated = deAllocationsData.reduce(
        //   (sum, allocation) => sum + Number(allocation.allocated_quantity || 0),
        //   0,
        // );

        const totalReturnQuantity = deAllocationsData.reduce(
          (sum, allocation) => sum + Number(allocation.return_quantity || 0),
          0,
        );

        const quantity = Number(line.quantity || 0);

        return {
          ...line,
          allocations: deAllocationsData,
          initialAllocations: deAllocationsData,
          is_allocated:
            quantity > 0 && Math.abs(totalReturnQuantity - quantity) < 0.000001,

          // is_allocated: quantity > 0 && totalAllocated >= quantity,
        };
      }),
    );

    setIsDeAllocModalOpen(false);
    setActiveDeAllocationLineKey(null);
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
              const lineKey = getLineKey(line) || `line-${index}`;
              const displayQty = Number(line.quantity || 0);
              const returnedQty = Number(line.returned_quantity || 0);
              const isStockReturned = returnedQty > 0;
              const isFullyReturned =
                returnedQty >= displayQty && displayQty > 0;

              const isLineDisabled = isReadonly || isStockReturned;

              const displayUnitCost = Number(line.unit_cost || 0);
              const displayOriginalAmount = displayUnitCost * displayQty;
              const displayDiscountValue = Number(line.discount_value || 0);
              const displayDiscountAmount = Number(line.discount_amount || 0);
              const displayVATAmount = Number(line.vat_amount || 0);
              const displayVatPercent = Number(line.vat_percent || 0);
              const displayAvailableStock =
                line.available_stock !== undefined
                  ? Number(line.available_stock)
                  : undefined;

              const currentAllocations =
                line.allocations || line.initialAllocations || [];
              // const totalAllocated = currentAllocations.reduce(
              //   (sum, a) => sum + Number(a.allocated_quantity || 0),
              //   0,
              // );

              const totalReturnAllocated = currentAllocations.reduce(
                (sum, a) => sum + Number(a.return_quantity || 0),
                0,
              );

              const isFullyAllocated =
                displayQty > 0 &&
                Math.abs(totalReturnAllocated - displayQty) < 0.000001;

              const isPartiallyAllocated =
                totalReturnAllocated > 0 && totalReturnAllocated < displayQty;

              // const isFullyAllocated =
              //   displayQty > 0 && totalAllocated === displayQty;
              // const isPartiallyAllocated =
              //   totalAllocated > 0 && totalAllocated < displayQty;

              return (
                <tr
                  // key={index}
                  // key={line._stableKey}
                  key={lineKey}
                  className={`transition-colors ${
                    isStockReturned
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
                          disabled={isLineDisabled}
                          title={line.account_name}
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
                      value={line.description || ""}
                      disabled={isLineDisabled}
                      onChange={(e) =>
                        updateLine(index, "description", e.target.value)
                      }
                      className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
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
                      className="w-full rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 p-1.5 text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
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
                  </td>

                  <td className="p-2 text-right font-mono font-semibold text-[11px] text-emerald-800 dark:text-emerald-300">
                    {Number(displayVATAmount || 0).toFixed(2)}
                  </td>

                  <td className="p-2 text-center">
                    <div className="flex items-center justify-center gap-2">
                      {line.line_type === "ITEM" ? (
                        <button
                          type="button"
                          disabled={isReadonly}
                          onClick={() => {
                            // const key = line._stableKey || line.id;
                            const key = getLineKey(line);

                            console.log("Opening allocation modal", {
                              key,
                              line,
                            });

                            if (!key) {
                              console.error(
                                "Allocation line has no stable key",
                                line,
                              );
                              return;
                            }

                            setActiveDeAllocationLineKey(key);
                            setIsDeAllocModalOpen(true);
                          }}
                          className={`flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 ${
                            isStockReturned
                              ? "text-amber-500"
                              : isFullyAllocated || line.is_allocated
                                ? "text-emerald-500"
                                : isPartiallyAllocated
                                  ? "text-amber-500"
                                  : "text-indigo-500"
                          }`}
                          title={
                            isStockReturned
                              ? `Stock Returned (${returnedQty}/${displayQty})`
                              : isFullyAllocated || line.is_allocated
                                ? "DeAllocated Stock (Complete)"
                                : isPartiallyAllocated
                                  ? `Partially De-Allocated (${totalReturnAllocated}/${displayQty})`
                                  : "Not De-Allocated"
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
                        disabled={(isReadonly && !line.energy_site_id) || !getLineKey(line)}
                        onClick={() => {
                          if (isReadonly) return;
                          setSiteLineKey(getLineKey(line));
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

                      {!isStockReturned ? (
                        <button
                          type="button"
                          onClick={() => removeLine(index)}
                          disabled={isReadonly}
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
      {/* MODALS */}
      <ItemLookupModal
        open={itemIndex !== null}
        onClose={() => setItemIndex(null)}
        onSelect={async (item: ItemLookupRecord) => {
          if (itemIndex === null) return;
          const updated = [...lines];

          // 1. Fetch Default Warehouse for the Item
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

          // 2. Resolve VAT Business Posting Group from Supplier / Purchase Order
          const vatBusinessGroupId = debitNote.purchase_posting_group_id || "";
          // debitNote.supplier_posting_group_id ||

          // 3. Resolve Product Posting Group from Item lookup (using vat_product_group_id from ItemLookupRecord)
          const vatProductGroupId = item.vat_product_group_id || "";

          // 4. Query VAT Posting Setup matrix to get the exact VAT percentage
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
                // Expecting vat_rate or vat_percent from the lookup API result
                calculatedVatPercent = Number(
                  vatData.data?.vat_rate ?? vatData.data?.vat_percent ?? 0,
                );
              }
            } catch (err) {
              console.error("Error resolving VAT posting setup rate:", err);
            }
          }

          updated[itemIndex] = calculateLine({
            ...updated[itemIndex],

            line_type: "ITEM",

            item_id: item.id,
            item_code: item.item_code,
            item_name: item.name,

            description: item.description || item.name,

            unit_cost: Number(item.standard_cost || 0),

            uom_id: item.base_uom_id,
            uom_name: item.base_uom_name || updated[itemIndex].uom_name,

            vat_percent: calculatedVatPercent,
            vat_business_posting_group_id: vatBusinessGroupId,
            vat_product_posting_group_id: vatProductGroupId,

            warehouse_id: defaultWarehouse?.id,
            warehouse_code: defaultWarehouse?.code,
            warehouse_name: defaultWarehouse?.name,

            allocations: undefined,
            initialAllocations: undefined,
            is_allocated: false,
          });

          setLines(updated);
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
            ? lines.find((l) => getLineKey(l) === siteLineKey)?.energy_site_id ?? null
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
          const updated = [...lines];

          updated[warehouseIndex] = {
            ...updated[warehouseIndex],
            warehouse_id: warehouse.id,
            warehouse_code: warehouse.code,
            warehouse_name: warehouse.name,
          };

          setLines(updated);
          setWarehouseIndex(null);
        }}
      />

      {isDeAllocModalOpen && activeDeAllocLine && (
        <StockDeAllocationModal
          open={isDeAllocModalOpen}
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
