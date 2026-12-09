// app/components/shared/modals/ItemLookupModal.tsx

"use client";

import { Button } from "@/components/ui/button";
import { useEffect, useState, useCallback, useMemo } from "react";
import { Icon } from "@iconify/react";
import { useDebounce } from "@/lib/hooks/useDebounce";

export type ItemLookupRecord = {
  id: string;
  item_code: string;
  barcode?: string;
  name: string;
  description?: string;
  item_type?: number;
  standard_cost?: number;
  standard_sales_price?: number;
  inventory_gl_id?: string;
  purchase_gl_id?: string;
  vat_product_group_id?: string;
  sales_gl_id?: string;
  cogs_gl_id?: string;
  base_uom_id?: string;
  base_uom_name?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect?: (item: ItemLookupRecord) => void;
  onSelectMultiple?: (items: ItemLookupRecord[]) => void;
  itemType?: string | number;
  multiple?: boolean;
};

export default function ItemLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  itemType,
  multiple = false,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<ItemLookupRecord[]>([]);
  const [selectedItemsMap, setSelectedItemsMap] = useState<Map<string, ItemLookupRecord>>(new Map());

  // Search terms & debounce
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 300);

  // Pagination state
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 1,
  });

  // Reset selections when modal re-opens
  useEffect(() => {
    if (open) {
      setSelectedItemsMap(new Map());
      setSearchTerm("");
      setPage(1);
    }
  }, [open]);

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);

      const params = new URLSearchParams();
      if (debouncedSearch) params.append("q", debouncedSearch);
      if (itemType !== undefined && itemType !== null && itemType !== "") {
        params.append("item_type", itemType.toString());
      }
      params.append("page", page.toString());
      params.append("limit", limit.toString());

      const res = await fetch(`/api/lookups/items?${params.toString()}`);

      if (!res.ok) {
        throw new Error("Failed to load items");
      }

      const json = await res.json();
      setItems(json.data || []);
      setPagination({
        total: json.pagination?.total || 0,
        totalPages: json.pagination?.totalPages || 1,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, itemType, page, limit]);

  // Reset page to 1 on new search term
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Re-fetch when open, page, limit, or debounced term changes
  useEffect(() => {
    if (open) {
      fetchItems();
    }
  }, [open, fetchItems]);

  const handleClearSearch = () => {
    setSearchTerm("");
    setPage(1);
  };

  // Selection handlers
  const toggleSelectItem = (item: ItemLookupRecord) => {
    setSelectedItemsMap((prevMap) => {
      const newMap = new Map(prevMap);
      if (newMap.has(item.id)) {
        newMap.delete(item.id);
      } else {
        newMap.set(item.id, item);
      }
      return newMap;
    });
  };

  const isAllCurrentPageSelected = useMemo(() => {
    if (items.length === 0) return false;
    return items.every((item) => selectedItemsMap.has(item.id));
  }, [items, selectedItemsMap]);

  const toggleSelectAllCurrentPage = () => {
    setSelectedItemsMap((prevMap) => {
      const newMap = new Map(prevMap);
      if (isAllCurrentPageSelected) {
        items.forEach((item) => newMap.delete(item.id));
      } else {
        items.forEach((item) => newMap.set(item.id, item));
      }
      return newMap;
    });
  };

  const handleConfirmMultiSelect = () => {
    const selectedList = Array.from(selectedItemsMap.values());

    if (selectedList.length === 0) return;

    if (onSelectMultiple) {
      onSelectMultiple(selectedList);
    }
    onClose();
  };

  const handleSelectItem = (item: ItemLookupRecord) => {
    if (onSelect) {
      onSelect(item);
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100">
        {/* HEADER */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon="tabler:box" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">Inventory</p>
              <h2 className="truncate text-base font-bold text-white">Select Item{multiple ? "s" : ""}</h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Icon icon="tabler:x" className="text-xl" />
          </button>
        </div>

        {/* SEARCH BAR & SUMMARY */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon
              icon="tabler:search"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg"
            />
            <input
              type="text"
              placeholder="Type to search code, barcode, item name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchTerm && (
              <button
                onClick={handleClearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <Icon icon="tabler:x" className="text-sm" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {loading && (
              <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                <Icon
                  icon="tabler:loader-2"
                  className="animate-spin text-base"
                />
                Searching...
              </span>
            )}
            {multiple && selectedItemsMap.size > 0 && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {selectedItemsMap.size} item(s) selected
              </span>
            )}
          </div>
        </div>

        {/* TABLE DATA */}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="sticky top-0 z-10 bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                {multiple && (
                  <th className="p-2.5 text-center w-10">
                    <input
                      type="checkbox"
                      checked={isAllCurrentPageSelected}
                      onChange={toggleSelectAllCurrentPage}
                      className="rounded border-slate-300 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                    />
                  </th>
                )}
                <th className="p-2.5 text-left font-semibold">Item Code</th>
                <th className="p-2.5 text-left font-semibold">Barcode</th>
                <th className="p-2.5 text-left font-semibold">Item Name</th>
                <th className="p-2.5 text-left font-semibold">Base UOM</th>
                <th className="p-2.5 text-right font-semibold">Std Cost</th>
                <th className="p-2.5 text-right font-semibold">Sales Price</th>
                <th className="p-2.5 text-center font-semibold">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {!loading && items.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 8 : 7}
                    className="text-center py-12 text-slate-500"
                  >
                    No items found matching your query
                  </td>
                </tr>
              )}

              {loading && items.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 8 : 7}
                    className="text-center py-12 text-slate-500"
                  >
                    Loading items...
                  </td>
                </tr>
              )}

              {items.map((item) => {
                const isSelected = selectedItemsMap.has(item.id);

                return (
                  <tr
                    key={item.id}
                    onClick={() => multiple && toggleSelectItem(item)}
                    className={`transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-emerald-50 dark:bg-emerald-950/30 shadow-[inset_3px_0_0_0_#059669]"
                        : "hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20"
                    }`}
                  >
                    {multiple && (
                      <td
                        className="p-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectItem(item)}
                          className="rounded border-slate-300 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="p-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {item.item_code}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {item.barcode || "—"}
                    </td>
                    <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {item.name}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {item.base_uom_name || "—"}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-600 dark:text-slate-400">
                      {item.standard_cost !== undefined &&
                      item.standard_cost !== null
                        ? Number(item.standard_cost).toFixed(2)
                        : "—"}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-600 dark:text-slate-400">
                      {item.standard_sales_price !== undefined &&
                      item.standard_sales_price !== null
                        ? Number(item.standard_sales_price).toFixed(2)
                        : "—"}
                    </td>
                    <td
                      className="p-2.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        onClick={() => handleSelectItem(item)}
                        className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-7 px-3 text-xs rounded-lg transition"
                      >
                        Select
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* FOOTER & PAGINATION */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          <div>
            Showing {items.length > 0 ? (page - 1) * limit + 1 : 0} to{" "}
            {Math.min(page * limit, pagination.total)} of {pagination.total}{" "}
            items
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded px-2 pr-4 py-1 w-12 text-xs focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
                disabled={page === 1 || loading}
                className="h-8 px-2"
              >
                <Icon icon="tabler:chevron-left" className="text-base" />
              </Button>
              <span className="px-2 font-medium">
                Page {page} of {pagination.totalPages || 1}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setPage((prev) => Math.min(prev + 1, pagination.totalPages))
                }
                disabled={page >= pagination.totalPages || loading}
                className="h-8 px-2"
              >
                <Icon icon="tabler:chevron-right" className="text-base" />
              </Button>
            </div>

            {multiple && (
              <Button
                disabled={selectedItemsMap.size === 0}
                onClick={handleConfirmMultiSelect}
                className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-8 px-4 text-xs rounded-lg transition disabled:opacity-50"
              >
                Add Selected ({selectedItemsMap.size})
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
