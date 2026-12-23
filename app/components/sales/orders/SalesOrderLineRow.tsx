// app/components/sales/orders/SalesOrderLineRow.tsx
//
// One row of the Sales Order lines table. Memoised: typing in one row re-renders only that
// row (the other rows keep the same line object and the same stable actions).

"use client";

import { memo } from "react";
import { Icon } from "@iconify/react";

import ExpectedRebateHint from "@/app/components/shared/ExpectedRebateHint";
import NumericTextInput from "@/components/ui/NumericTextInput";
import type { SalesOrderLineUI } from "@/types/sales-order";

export type VatPostingOption = {
  id: string;
  code: string;
  description?: string;
  vat_percent: number;
  vat_product_group_id?: string;
};

/** Stable identity of a line in the table (saved id, else the key given when it was added). */
export const soLineKey = (line: SalesOrderLineUI, index: number): string =>
  String(line.id || line._key || `temp-line-${index}`);

export type SoLineRowActions = {
  update: <K extends keyof SalesOrderLineUI>(key: string, field: K, value: SalesOrderLineUI[K]) => void;
  changeVat: (key: string, vatOptionId: string) => void;
  pickItem: (index: number) => void;
  pickGl: (index: number) => void;
  pickWarehouse: (index: number) => void;
  allocate: (key: string) => void;
  pickSite: (key: string) => void;
  remove: (key: string) => void;
};

type Props = {
  line: SalesOrderLineUI;
  index: number;
  rowKey: string;
  isReadonly: boolean;
  vatOptions: VatPostingOption[];
  customerId?: string;
  currencyId?: string | null;
  postingDate?: string;
  actions: SoLineRowActions;
};

function SalesOrderLineRow({
  line,
  index,
  rowKey,
  isReadonly,
  vatOptions,
  customerId,
  currencyId,
  postingDate,
  actions,
}: Props) {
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
                onClick={() => actions.pickItem(index)}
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
                onClick={() => actions.pickGl(index)}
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
              actions.update(rowKey, "description", event.target.value)
            }
            className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
          />
        </td>

        <td className="p-2">
          <NumericTextInput
            value={displayQty}
            allowDecimals={false}
            disabled={isLineDisabled || line.line_type === "COMMENT"}
            onChange={(value) => actions.update(rowKey, "quantity", value)}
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
                onClick={() => actions.pickWarehouse(index)}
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
              actions.update(rowKey, "unit_price", value)
            }
            className="rounded-md border border-slate-200 bg-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 px-2 py-1.5 w-full text-right text-[11px] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:disabled:bg-slate-800/60"
          />
        </td>

        <td className="p-2">
          <select
            value={line.discount_type || "PERCENT"}
            disabled={isLineDisabled}
            onChange={(event) =>
              actions.update(rowKey, "discount_type", event.target.value as "PERCENT" | "FIXED")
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
              actions.update(rowKey, "discount_value", value)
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
            onChange={(e) => actions.changeVat(rowKey, e.target.value)}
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
                partyId={customerId}
                rebateType="SALES"
                itemId={line.item_id}
                uomId={line.uom_id ?? null}
                quantity={displayQty}
                netAmount={displayNetAmount}
                currencyId={currencyId ?? null}
                postingDate={postingDate}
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
                          onClick={() => actions.allocate(rowKey)}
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
                actions.pickSite(rowKey);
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
                onClick={() => actions.remove(rowKey)}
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
}

export default memo(SalesOrderLineRow);
