// app/components/shared/modals/WarehouseLookupModal.tsx

"use client";

import { Button } from "@/components/ui/button";
import { useEffect, useState, useCallback, useMemo } from "react";
import { Icon } from "@iconify/react";
import { useDebounce } from "@/lib/hooks/useDebounce";

export type WarehouseLookupRecord = {
  id: string;
  code: string;
  name: string;
  type?: string;
  status?: number;
  primary_location_name?: string;
  total_stock?: number;
  allocated_stock?: number;
  available_stock?: number;
  /** Parts of allocated_stock: sales-order reservations and draft stock transfers. */
  sales_reserved_stock?: number;
  transfer_held_stock?: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect?: (warehouse: WarehouseLookupRecord) => void;
  onSelectMultiple?: (warehouses: WarehouseLookupRecord[]) => void;
  type?: string;
  multiple?: boolean;
  itemId?: string;
};

export default function WarehouseLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  type,
  multiple = false,
  itemId,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseLookupRecord[]>([]);
  const [selectedWarehousesMap, setSelectedWarehousesMap] = useState<
    Map<string, WarehouseLookupRecord>
  >(new Map());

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
      setSelectedWarehousesMap(new Map());
      setSearchTerm("");
      setPage(1);
    }
  }, [open]);

  const fetchWarehouses = useCallback(async () => {
    try {
      setLoading(true);

      const params = new URLSearchParams();
      if (debouncedSearch) params.append("q", debouncedSearch);
      if (type) params.append("type", type);
      if (itemId) params.append("itemId", itemId);

      params.append("page", page.toString());
      params.append("limit", limit.toString());

      const res = await fetch(`/api/lookups/warehouses?${params.toString()}`);

      if (!res.ok) {
        throw new Error("Failed to load warehouses");
      }

      const json = await res.json();
      setWarehouses(json.data || []);
      setPagination({
        total: json.pagination?.total || 0,
        totalPages: json.pagination?.totalPages || 1,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, type, itemId, page, limit]);

  // Reset page to 1 on new search term
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Re-fetch when open, page, limit, or debounced term changes
  useEffect(() => {
    if (open) {
      fetchWarehouses();
    }
  }, [open, fetchWarehouses]);

  const handleClearSearch = () => {
    setSearchTerm("");
    setPage(1);
  };

  // Selection handlers
  const toggleSelectWarehouse = (warehouse: WarehouseLookupRecord) => {
    setSelectedWarehousesMap((prevMap) => {
      const newMap = new Map(prevMap);
      if (newMap.has(warehouse.id)) {
        newMap.delete(warehouse.id);
      } else {
        newMap.set(warehouse.id, warehouse);
      }
      return newMap;
    });
  };

  const isAllCurrentPageSelected = useMemo(() => {
    if (warehouses.length === 0) return false;
    return warehouses.every((wh) => selectedWarehousesMap.has(wh.id));
  }, [warehouses, selectedWarehousesMap]);

  const toggleSelectAllCurrentPage = () => {
    setSelectedWarehousesMap((prevMap) => {
      const newMap = new Map(prevMap);
      if (isAllCurrentPageSelected) {
        warehouses.forEach((wh) => newMap.delete(wh.id));
      } else {
        warehouses.forEach((wh) => newMap.set(wh.id, wh));
      }
      return newMap;
    });
  };

  const handleConfirmMultiSelect = () => {
    const selectedList = Array.from(selectedWarehousesMap.values());
    if (selectedList.length === 0) return;

    if (onSelectMultiple) {
      onSelectMultiple(selectedList);
    }
    onClose();
  };

  const handleSelectWarehouse = (warehouse: WarehouseLookupRecord) => {
    if (onSelect) {
      onSelect(warehouse);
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
              <Icon icon="tabler:building-warehouse" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">Warehouses</p>
              <h2 className="truncate text-base font-bold text-white">Select Warehouse{multiple ? "s" : ""} {itemId ? "(Item Filtered)" : ""}</h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Icon icon="tabler:x" className="text-xl" />
          </button>
        </div>

        {/* SEARCH BAR */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon
              icon="tabler:search"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg"
            />
            <input
              type="text"
              placeholder="Type to search code, warehouse name, location..."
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
                />{" "}
                Searching...
              </span>
            )}
            {multiple && selectedWarehousesMap.size > 0 && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {selectedWarehousesMap.size} warehouse(s) selected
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
                <th className="p-2.5 text-left font-semibold">
                  Warehouse Code
                </th>
                <th className="p-2.5 text-left font-semibold">
                  Warehouse Name
                </th>
                <th className="p-2.5 text-left font-semibold">Type</th>
                <th className="p-2.5 text-left font-semibold">
                  Primary Location
                </th>
                <th className="p-2.5 text-right font-semibold">Total Stock</th>
                <th className="p-2.5 text-right font-semibold">
                  Allocated Stock
                </th>
                <th className="p-2.5 text-right font-semibold">
                  Available Stock
                </th>
                <th className="p-2.5 text-center font-semibold">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {!loading && warehouses.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 9 : 8}
                    className="text-center py-12 text-slate-500"
                  >
                    No warehouses found matching your query
                  </td>
                </tr>
              )}

              {loading && warehouses.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 9 : 8}
                    className="text-center py-12 text-slate-500"
                  >
                    Loading warehouses...
                  </td>
                </tr>
              )}

              {warehouses.map((wh) => {
                const isSelected = selectedWarehousesMap.has(wh.id);

                return (
                  <tr
                    key={wh.id}
                    onClick={() => multiple && toggleSelectWarehouse(wh)}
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
                          onChange={() => toggleSelectWarehouse(wh)}
                          className="rounded border-slate-300 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="p-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {wh.code}
                    </td>
                    <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {wh.name}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400 capitalize">
                      {wh.type || "—"}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {wh.primary_location_name || "—"}
                    </td>
                    <td className="p-2.5 text-right font-medium text-slate-900 dark:text-slate-100">
                      {Number(wh.total_stock || 0).toLocaleString()}
                    </td>
                    <td
                      className="p-2.5 text-right font-medium text-amber-600 dark:text-amber-400"
                      title={`Sales orders: ${Number(wh.sales_reserved_stock || 0).toLocaleString()} · Draft transfers: ${Number(wh.transfer_held_stock || 0).toLocaleString()}`}
                    >
                      {Number(wh.allocated_stock || 0).toLocaleString()}
                    </td>
                    <td className="p-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {Number(wh.available_stock || 0).toLocaleString()}
                    </td>
                    <td
                      className="p-2.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        onClick={() => handleSelectWarehouse(wh)}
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
            Showing {warehouses.length > 0 ? (page - 1) * limit + 1 : 0} to{" "}
            {Math.min(page * limit, pagination.total)} of {pagination.total}{" "}
            warehouses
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
                disabled={selectedWarehousesMap.size === 0}
                onClick={handleConfirmMultiSelect}
                className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-8 px-4 text-xs rounded-lg transition disabled:opacity-50"
              >
                Add Selected ({selectedWarehousesMap.size})
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
/* 
"use client";

import { Button } from "@/components/ui/button";
import { useEffect, useState, useCallback, useMemo } from "react";
import { Icon } from "@iconify/react";
import { useDebounce } from "@/lib/hooks/useDebounce";

export type WarehouseLookupRecord = {
  id: string;
  code: string;
  name: string;
  type?: string;
  status?: number;
  primary_location_name?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect?: (warehouse: WarehouseLookupRecord) => void;
  onSelectMultiple?: (warehouses: WarehouseLookupRecord[]) => void;
  type?: string;
  multiple?: boolean;
};

export default function WarehouseLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  type,
  multiple = false,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseLookupRecord[]>([]);
  const [selectedWarehousesMap, setSelectedWarehousesMap] = useState<Map<string, WarehouseLookupRecord>>(new Map());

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
      setSelectedWarehousesMap(new Map());
      setSearchTerm("");
      setPage(1);
    }
  }, [open]);

  const fetchWarehouses = useCallback(async () => {
    try {
      setLoading(true);

      const params = new URLSearchParams();
      if (debouncedSearch) params.append("q", debouncedSearch);
      if (type) params.append("type", type);
      params.append("page", page.toString());
      params.append("limit", limit.toString());

      const res = await fetch(`/api/lookups/warehouses?${params.toString()}`);

      if (!res.ok) {
        throw new Error("Failed to load warehouses");
      }

      const json = await res.json();
      setWarehouses(json.data || []);
      setPagination({
        total: json.pagination?.total || 0,
        totalPages: json.pagination?.totalPages || 1,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, type, page, limit]);

  // Reset page to 1 on new search term
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Re-fetch when open, page, limit, or debounced term changes
  useEffect(() => {
    if (open) {
      fetchWarehouses();
    }
  }, [open, fetchWarehouses]);

  const handleClearSearch = () => {
    setSearchTerm("");
    setPage(1);
  };

  // Selection handlers
  const toggleSelectWarehouse = (warehouse: WarehouseLookupRecord) => {
    setSelectedWarehousesMap((prevMap) => {
      const newMap = new Map(prevMap);
      if (newMap.has(warehouse.id)) {
        newMap.delete(warehouse.id);
      } else {
        newMap.set(warehouse.id, warehouse);
      }
      return newMap;
    });
  };

  const isAllCurrentPageSelected = useMemo(() => {
    if (warehouses.length === 0) return false;
    return warehouses.every((wh) => selectedWarehousesMap.has(wh.id));
  }, [warehouses, selectedWarehousesMap]);

  const toggleSelectAllCurrentPage = () => {
    setSelectedWarehousesMap((prevMap) => {
      const newMap = new Map(prevMap);
      if (isAllCurrentPageSelected) {
        warehouses.forEach((wh) => newMap.delete(wh.id));
      } else {
        warehouses.forEach((wh) => newMap.set(wh.id, wh));
      }
      return newMap;
    });
  };

  const handleConfirmMultiSelect = () => {
    const selectedList = Array.from(selectedWarehousesMap.values());
    if (selectedList.length === 0) return;

    if (onSelectMultiple) {
      onSelectMultiple(selectedList);
    }
    onClose();
  };

  const handleSelectWarehouse = (warehouse: WarehouseLookupRecord) => {
    if (onSelect) {
      onSelect(warehouse);
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100">
        
   
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon="tabler:building-warehouse" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">Warehouses</p>
              <h2 className="truncate text-base font-bold text-white">Select Warehouse{multiple ? "s" : ""}</h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Icon icon="tabler:x" className="text-xl" />
          </button>
        </div>


        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-5 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Icon
              icon="tabler:search"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg"
            />
            <input
              type="text"
              placeholder="Type to search code, warehouse name, location..."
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
                <Icon icon="tabler:loader-2" className="animate-spin text-base" /> Searching...
              </span>
            )}
            {multiple && selectedWarehousesMap.size > 0 && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {selectedWarehousesMap.size} warehouse(s) selected
              </span>
            )}
          </div>
        </div>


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
                <th className="p-2.5 text-left font-semibold">Warehouse Code</th>
                <th className="p-2.5 text-left font-semibold">Warehouse Name</th>
                <th className="p-2.5 text-left font-semibold">Type</th>
                <th className="p-2.5 text-left font-semibold">Primary Location</th>
                <th className="p-2.5 text-center font-semibold">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {!loading && warehouses.length === 0 && (
                <tr>
                  <td colSpan={multiple ? 6 : 5} className="text-center py-12 text-slate-500">
                    No warehouses found matching your query
                  </td>
                </tr>
              )}

              {loading && warehouses.length === 0 && (
                <tr>
                  <td colSpan={multiple ? 6 : 5} className="text-center py-12 text-slate-500">
                    Loading warehouses...
                  </td>
                </tr>
              )}

              {warehouses.map((wh) => {
                const isSelected = selectedWarehousesMap.has(wh.id);

                return (
                  <tr
                    key={wh.id}
                    onClick={() => multiple && toggleSelectWarehouse(wh)}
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
                          onChange={() => toggleSelectWarehouse(wh)}
                          className="rounded border-slate-300 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="p-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {wh.code}
                    </td>
                    <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {wh.name}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400 capitalize">
                      {wh.type || "—"}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {wh.primary_location_name || "—"}
                    </td>
                    <td
                      className="p-2.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        onClick={() => handleSelectWarehouse(wh)}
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

    
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          <div>
            Showing {warehouses.length > 0 ? (page - 1) * limit + 1 : 0} to{" "}
            {Math.min(page * limit, pagination.total)} of {pagination.total} warehouses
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
                className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 w-12 text-xs focus:outline-none"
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
                disabled={selectedWarehousesMap.size === 0}
                onClick={handleConfirmMultiSelect}
                className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-8 px-4 text-xs rounded-lg transition disabled:opacity-50"
              >
                Add Selected ({selectedWarehousesMap.size})
              </Button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
} */
