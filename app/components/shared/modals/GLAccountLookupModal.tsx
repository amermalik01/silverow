// app/components/shared/modals/GLAccountLookupModal.tsx

"use client";

import { Button } from "@/components/ui/button";
import { useEffect, useState, useCallback } from "react";
import { Icon } from "@iconify/react";
import { useDebounce } from "@/lib/hooks/useDebounce";

export type GLAccountLookupRecord = {
  id: string;
  code: string;
  name: string;
  account_type?: string;
  description?: string;
  parent_name?: string | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect?: (account: GLAccountLookupRecord) => void;
  onSelectMultiple?: (accounts: GLAccountLookupRecord[]) => void;
  multiple?: boolean;
  accountType?: string;
};

export default function GLAccountLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  multiple = false,
  accountType,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<GLAccountLookupRecord[]>([]);
  const [selectedRecords, setSelectedRecords] = useState<
    GLAccountLookupRecord[]
  >([]);

  // Search terms & debounce
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 300);

  // Pagination state
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(100);
  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 1,
  });

  const fetchAccounts = useCallback(async () => {
    try {
      setLoading(true);

      const params = new URLSearchParams();
      if (debouncedSearch) params.append("q", debouncedSearch);
      if (accountType) params.append("account_type", accountType);
      params.append("page", page.toString());
      params.append("limit", limit.toString());

      const res = await fetch(`/api/lookups/gl-accounts?${params.toString()}`);

      if (!res.ok) {
        throw new Error("Failed to load GL accounts");
      }

      const json = await res.json();
      setAccounts(json.data || []);
      if (json.pagination) {
        setPagination({
          total: json.pagination.total || 0,
          totalPages: json.pagination.totalPages || 1,
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, accountType, page, limit]);

  // Reset page to 1 on new search term
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Re-fetch and reset selections when modal opens
  useEffect(() => {
    if (open) {
      fetchAccounts();
      setSelectedRecords([]);
    }
  }, [open, fetchAccounts]);

  const handleClear = () => {
    setSearchTerm("");
    setPage(1);
  };

  // Selection handlers for multiple mode
  const handleToggleRow = (acc: GLAccountLookupRecord) => {
    setSelectedRecords((prev) =>
      prev.some((item) => item.id === acc.id)
        ? prev.filter((item) => item.id !== acc.id)
        : [...prev, acc],
    );
  };

  const handleSelectAllOnPage = () => {
    const allSelected = accounts.every((acc) =>
      selectedRecords.some((r) => r.id === acc.id),
    );
    if (allSelected) {
      setSelectedRecords((prev) =>
        prev.filter((r) => !accounts.some((acc) => acc.id === r.id)),
      );
    } else {
      setSelectedRecords((prev) => {
        const uniqueNew = accounts.filter(
          (acc) => !prev.some((r) => r.id === acc.id),
        );
        return [...prev, ...uniqueNew];
      });
    }
  };

  const handleSubmitBatch = () => {
    if (onSelectMultiple) {
      onSelectMultiple(selectedRecords);
    }
    onClose();
  };

  if (!open) return null;

  const isAllOnPageSelected =
    accounts.length > 0 &&
    accounts.every((acc) => selectedRecords.some((r) => r.id === acc.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100">
        {/* HEADER */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon="tabler:calculator" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">Chart of Accounts</p>
              <h2 className="truncate text-base font-bold text-white">{multiple ? "Select G/L Account(s)" : "Select GL Account"}</h2>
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
              placeholder="Type to search code, account name, description..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchTerm && (
              <button
                onClick={handleClear}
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

            {multiple && selectedRecords.length > 0 && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {selectedRecords.length} GL Account(s) selected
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
                  <th className="p-2.5 w-10 text-center font-semibold">
                    <input
                      type="checkbox"
                      checked={isAllOnPageSelected}
                      onChange={handleSelectAllOnPage}
                      className="rounded border-slate-300 dark:border-slate-700 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                    />
                  </th>
                )}
                <th className="p-2.5 text-left font-semibold">Account Code</th>
                <th className="p-2.5 text-left font-semibold">Account Name</th>
                <th className="p-2.5 text-left font-semibold">Type</th>
                <th className="p-2.5 text-left font-semibold">Description</th>
                {/* {!multiple && ( */}
                  <th className="p-2.5 text-center font-semibold">Action</th>
                {/* )} */}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {!loading && accounts.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 5 : 5}
                    className="text-center py-12 text-slate-500"
                  >
                    No GL accounts found matching your query
                  </td>
                </tr>
              )}

              {loading && accounts.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 5 : 5}
                    className="text-center py-12 text-slate-500"
                  >
                    Loading GL accounts...
                  </td>
                </tr>
              )}

              {accounts.map((acc) => {
                const isChecked = selectedRecords.some(
                  (item) => item.id === acc.id,
                );
                return (
                  <tr
                    key={acc.id}
                    onClick={() => {
                      if (multiple) {
                        handleToggleRow(acc);
                      }
                    }}
                    className={`transition-colors ${
                      multiple ? "cursor-pointer" : ""
                    } ${
                      isChecked
                        ? "bg-emerald-50/60 dark:bg-emerald-950/30 hover:bg-emerald-100/60 dark:hover:bg-emerald-950/50"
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
                          checked={isChecked}
                          onChange={() => handleToggleRow(acc)}
                          className="rounded border-slate-300 dark:border-slate-700 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="p-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {acc.code}
                    </td>
                    <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {acc.name}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400 capitalize">
                      {acc.account_type || "—"}
                    </td>
                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {acc.description || "—"}
                    </td>
                    {/* {!multiple && ( */}
                      <td className="p-2.5 text-center">
                        <Button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onSelect) onSelect(acc);
                            onClose();
                          }}
                          className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-7 px-3 text-xs rounded-lg transition"
                        >
                          Select
                        </Button>
                      </td>
                    {/* )} */}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* FOOTER & PAGINATION */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">

          <div>
            Showing {accounts.length > 0 ? (page - 1) * limit + 1 : 0} to{" "}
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
              <div className="flex items-center gap-2 border-r border-slate-200 dark:border-slate-700 pr-4">
                <Button
                  onClick={handleSubmitBatch}
                  disabled={selectedRecords.length === 0}
                  className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-8 px-3 text-xs rounded-lg transition disabled:opacity-40"
                >
                  Add Selected ({selectedRecords.length})
                </Button>
                <Button
                  variant="outline"
                  onClick={onClose}
                  className="h-8 px-3 text-xs rounded"
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* "use client";

import { useEffect, useState } from "react";
import { Search, RotateCcw, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";

export type GLAccountLookupRecord = {
  id: string;
  code: string;
  name: string;
  account_type: string;
  description?: string;
  parent_name?: string | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect: (account: GLAccountLookupRecord) => void;
  onSelectMultiple?: (accounts: GLAccountLookupRecord[]) => void;
  multiple?: boolean;
};

type ApiResponse = {
  data: GLAccountLookupRecord[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

export default function GLAccountLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  multiple = false,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<GLAccountLookupRecord[]>([]);
  const [selectedRecords, setSelectedRecords] = useState<
    GLAccountLookupRecord[]
  >([]);

  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 50,
    totalPages: 1,
  });

  const [filters, setFilters] = useState({
    search: "",
    code: "",
    name: "",
    account_type: "",
  });

  const loadAccounts = async (page = pagination.page) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) params.append(key, value);
      });

      params.append("page", String(page));
      params.append("limit", String(pagination.limit));

      const res = await fetch(`/api/lookups/gl-accounts?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load accounts");

      const json: ApiResponse = await res.json();
      setAccounts(json.data || []);
      setPagination(
        json.pagination || { total: 0, page: 1, limit: 50, totalPages: 1 },
      );
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadAccounts(1);
      setSelectedRecords([]);
    }
  }, [open]);

  const changePage = (page: number) => {
    if (page < 1 || page > pagination.totalPages) return;
    loadAccounts(page);
  };

  const handleToggleRow = (acc: GLAccountLookupRecord) => {
    if (selectedRecords.some((item) => item.id === acc.id)) {
      setSelectedRecords((prev) => prev.filter((item) => item.id !== acc.id));
    } else {
      setSelectedRecords((prev) => [...prev, acc]);
    }
  };

  const handleSelectAllOnPage = () => {
    const allSelected = accounts.every((acc) =>
      selectedRecords.some((r) => r.id === acc.id),
    );
    if (allSelected) {
      setSelectedRecords((prev) =>
        prev.filter((r) => !accounts.some((acc) => acc.id === r.id)),
      );
    } else {
      setSelectedRecords((prev) => {
        const uniqueNew = accounts.filter(
          (acc) => !prev.some((r) => r.id === acc.id),
        );
        return [...prev, ...uniqueNew];
      });
    }
  };

  const handleSubmitBatch = () => {
    if (onSelectMultiple) {
      onSelectMultiple(selectedRecords);
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white text-slate-800 rounded-xl shadow-2xl w-full max-w-5xl flex flex-col max-h-[85vh] border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex justify-between items-center px-6 py-4 bg-slate-50 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Select G/L Account(s)
            </h2>
            <p className="text-xs text-slate-500 font-normal">
              Search and select general ledger posting accounts
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-lg p-1 hover:bg-slate-200/50 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 bg-slate-50/50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            placeholder="Global search keyword..."
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
          />
          <input
            placeholder="Filter by G/L No..."
            value={filters.code}
            onChange={(e) => setFilters({ ...filters, code: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
          />
          <input
            placeholder="Filter by Account Name..."
            value={filters.name}
            onChange={(e) => setFilters({ ...filters, name: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
          />

          <div className="flex gap-1.5">
            <Button
              onClick={() => loadAccounts(1)}
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-semibold text-xs rounded-lg transition flex items-center justify-center gap-1.5 shadow-xs"
            >
              <Search className="h-3.5 w-3.5" /> Search
            </Button>
            <Button
              onClick={() => {
                setFilters({
                  search: "",
                  code: "",
                  name: "",
                  account_type: "",
                });
                setTimeout(() => loadAccounts(1), 0);
              }}
              className="px-2.5 border border-slate-200 hover:bg-slate-100 text-slate-600 rounded-lg transition flex items-center justify-center bg-white"
              title="Reset Filters"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse text-xs table-fixed">
            <thead className="bg-slate-100/80 text-slate-600 font-semibold sticky top-0 border-b border-slate-200 z-10 backdrop-blur-xs">
              <tr>
                {multiple && (
                  <th className="p-3 w-12 text-center">
                    <input
                      type="checkbox"
                      checked={
                        accounts.length > 0 &&
                        accounts.every((acc) =>
                          selectedRecords.some((r) => r.id === acc.id),
                        )
                      }
                      onChange={handleSelectAllOnPage}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                    />
                  </th>
                )}
                <th className="p-3 w-36">G/L No.</th>
                <th className="p-3">Account Name</th>
                <th className="p-3 w-32">Type</th>
                {!multiple && <th className="p-3 text-center w-24">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
              {loading ? (
                <tr>
                  <td
                    colSpan={multiple ? 5 : 4}
                    className="p-10 text-center font-normal text-slate-400 italic"
                  >
                    Loading chart of accounts...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={multiple ? 5 : 4}
                    className="p-10 text-center font-normal text-slate-400 italic"
                  >
                    No active G/L accounts discovered.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const isChecked = selectedRecords.some(
                    (item) => item.id === acc.id,
                  );
                  return (
                    <tr
                      key={acc.id}
                      onClick={() => {
                        if (multiple) {
                          handleToggleRow(acc);
                        } else {
                          onSelect(acc);
                          onClose();
                        }
                      }}
                      className={`hover:bg-slate-50 transition cursor-pointer ${
                        isChecked
                          ? "bg-emerald-50/50 hover:bg-emerald-50/80"
                          : ""
                      }`}
                    >
                      {multiple && (
                        <td
                          className="p-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleRow(acc)}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="p-3 font-mono font-bold text-slate-900">
                        {acc.code}
                      </td>
                      <td className="p-3 text-slate-800 font-sans font-medium">
                        {acc.name}
                      </td>
                      <td className="p-3 text-slate-500 font-sans text-[11px]">
                        {acc.account_type || "-"}
                      </td>
                      {!multiple && (
                        <td
                          className="p-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            onClick={() => {
                              onSelect(acc);
                              onClose();
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded shadow-xs transition"
                          >
                            Select
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 font-medium">
            {multiple && (
              <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded mr-2">
                {selectedRecords.length} Selected
              </span>
            )}
            Showing{" "}
            {accounts.length > 0
              ? (pagination.page - 1) * pagination.limit + 1
              : 0}{" "}
            to {Math.min(pagination.page * pagination.limit, pagination.total)}{" "}
            of {pagination.total} Records
          </div>

          <div className="flex items-center gap-3">
            {multiple && (
              <div className="flex gap-1.5 border-r pr-3 border-slate-200">
                <Button
                  onClick={handleSubmitBatch}
                  disabled={selectedRecords.length === 0}
                  variant="save"
                  // className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-1.5 rounded-lg transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Add Selected
                </Button>
                <Button
                  onClick={onClose}
                  variant="cancel"
                >
                  Cancel
                </Button>
              </div>
            )}

            <div className="flex gap-1">
              <Button
                onClick={() => changePage(pagination.page - 1)}
                disabled={pagination.page <= 1 || loading}
                className="border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-bold px-2.5 py-1 rounded-lg text-xs disabled:opacity-40 transition"
              >
                ‹ Prev
              </Button>
              <div className="border border-slate-200 bg-white font-mono px-3 py-1 rounded-lg text-xs text-slate-700 flex items-center font-bold">
                {pagination.page} / {pagination.totalPages || 1}
              </div>
              <Button
                onClick={() => changePage(pagination.page + 1)}
                disabled={pagination.page >= pagination.totalPages || loading}
                className="border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-bold px-2.5 py-1 rounded-lg text-xs disabled:opacity-40 transition"
              >
                Next ›
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
} */
