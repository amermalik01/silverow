// app/components/shared/modals/SupplierLookupModal.tsx
"use client";

import { Button } from "@/components/ui/button";
import { useEffect, useState, useCallback } from "react";
import { Icon } from "@iconify/react";
import { useDebounce } from "@/lib/hooks/useDebounce";

export type SupplierLookupItem = {
  id: string;
  supplier_code?: string;
  name: string;

  email?: string;
  phone?: string;

  city?: string;
  postcode?: string;
  country?: string;

  credit_limit?: number;
  currency_id?: string;
  vat_reg_no?: string;

  anonymous_supplier?: boolean;
  purchaser_code?: string;
  assign_person_id?: string;

  finance_contact_person?: string;
  finance_email?: string;
  finance_phone?: string;
  finance_fax?: string;
  finance_alt_contact?: string;
  finance_alt_email?: string;

  payment_terms?: string;
  paymentterms?: string;
  payment_method?: string;
  company_reg_no?: string;
  supplier_vat_no?: string;
  payable_bank?: string;
  gl_account_receivable?: string;
  gl_account_payable?: string;
  posting_group?: string;
  purchase_posting_group_id?: string;

  finance_charge?: string;
  has_finance_charge?: boolean;
  insurance_charge?: string;
  has_insurance_charge?: boolean;
  exclude_from_aging_report?: boolean;

  e_reminder?: boolean;
  e_statement?: boolean;
  e_invoice?: boolean;
  e_purchase_order?: boolean;
  e_debit_note?: boolean;
  e_remittance_advice?: boolean;

  bank_account_name?: string;
  bank_sort_code?: string;
  bank_account_no?: string;
  bank_swift_bic?: string;
  bank_iban?: string;
  bank_name?: string;
  bank_address?: string;
  bank_address_2?: string;

  primary_address?: SupplierAddress | null;
  billing_address?: SupplierAddress | null;
  shipping_address?: SupplierAddress | null;
};

export type SupplierAddress = {
  address_type: "billing" | "shipping";
  name?: string;
  address_1?: string;
  address_2?: string;
  city?: string;
  state?: string;
  postcode?: string;
  country?: string;
  phone?: string;
  email?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;

  // Single select
  onSelect?: (supplier: SupplierLookupItem) => void;

  // Multiple select
  onSelectMultiple?: (suppliers: SupplierLookupItem[]) => void;

  // Selection mode
  multiple?: boolean;
};

export default function SupplierLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  multiple = false,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierLookupItem[]>([]);

  // Multiple-selection state
  const [selectedRecords, setSelectedRecords] = useState<
    SupplierLookupItem[]
  >([]);

  // Search
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 300);

  // Pagination
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 1,
  });

  const fetchSuppliers = useCallback(async () => {
    try {
      setLoading(true);

      const params = new URLSearchParams();
      if (debouncedSearch) params.append("q", debouncedSearch);
      params.append("page", page.toString());
      params.append("limit", limit.toString());

      const res = await fetch(
        `/api/purchase-orders/suppliers?${params.toString()}`,
      );

      if (!res.ok) {
        throw new Error("Failed to load suppliers");
      }

      const json = await res.json();
      setSuppliers(json.data || []);
      setPagination({
        total: json.pagination?.total || 0,
        totalPages: json.pagination?.totalPages || 1,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, page, limit]);

  // Reset to page 1 whenever debounced search query changes
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Re-fetch when open, page, limit, or debouncedSearch updates
  useEffect(() => {
    if (open) {
      fetchSuppliers();

      // Reset selections whenever modal opens
      setSelectedRecords([]);
    }
  }, [open, fetchSuppliers]);

  // Clear search
  const handleClear = () => {
    setSearchTerm("");
    setPage(1);
  };

  // Toggle one supplier
  const handleToggleRow = (supplier: SupplierLookupItem) => {
    setSelectedRecords((prev) =>
      prev.some((item) => item.id === supplier.id)
        ? prev.filter((item) => item.id !== supplier.id)
        : [...prev, supplier],
    );
  };

  // Select / deselect all suppliers on current page
  const handleSelectAllOnPage = () => {
    const allSelected =
      suppliers.length > 0 &&
      suppliers.every((supplier) =>
        selectedRecords.some((selected) => selected.id === supplier.id),
      );

    if (allSelected) {
      // Remove current page suppliers from selection
      setSelectedRecords((prev) =>
        prev.filter(
          (selected) =>
            !suppliers.some((supplier) => supplier.id === selected.id),
        ),
      );
    } else {
      // Add current page suppliers without duplicates
      setSelectedRecords((prev) => {
        const newRecords = suppliers.filter(
          (supplier) =>
            !prev.some((selected) => selected.id === supplier.id),
        );

        return [...prev, ...newRecords];
      });
    }
  };

  // Submit multiple selection
  const handleSubmitBatch = () => {
    if (selectedRecords.length === 0) {
      return;
    }

    if (onSelectMultiple) {
      onSelectMultiple(selectedRecords);
    }

    onClose();
  };

  if (!open) return null;

  const isAllOnPageSelected =
    suppliers.length > 0 &&
    suppliers.every((supplier) =>
      selectedRecords.some((selected) => selected.id === supplier.id),
    );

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
              <Icon icon="tabler:building-store" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">Suppliers</p>
              <h2 className="truncate text-base font-bold text-white">{multiple ? "Select Supplier(s)" : "Select Supplier"}</h2>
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
              placeholder="Type to search code, name, email, city..."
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
                {selectedRecords.length} Supplier(s) selected
              </span>
            )}
          </div>
        </div>

        {/* TABLE */}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="sticky top-0 z-10 bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
                {/* SELECT ALL CHECKBOX */}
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

                <th className="p-2.5 text-left font-semibold">Code</th>
                <th className="p-2.5 text-left font-semibold">
                  Supplier Name
                </th>
                <th className="p-2.5 text-left font-semibold">
                  Payment Terms
                </th>
                <th className="p-2.5 text-left font-semibold">Email</th>
                <th className="p-2.5 text-left font-semibold">Phone</th>
                <th className="p-2.5 text-left font-semibold">City</th>
                <th className="p-2.5 text-left font-semibold">Postcode</th>
                <th className="p-2.5 text-left font-semibold">Country</th>

                {!multiple && (
                  <th className="p-2.5 text-center font-semibold">
                    Action
                  </th>
                )}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {/* EMPTY STATE */}
              {!loading && suppliers.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 9 : 9}
                    className="text-center py-12 text-slate-500"
                  >
                    No suppliers found matching your query
                  </td>
                </tr>
              )}

              {/* LOADING STATE */}
              {loading && suppliers.length === 0 && (
                <tr>
                  <td
                    colSpan={multiple ? 9 : 9}
                    className="text-center py-12 text-slate-500"
                  >
                    Loading suppliers...
                  </td>
                </tr>
              )}

              {/* DATA */}
              {suppliers.map((supplier) => {
                const isChecked = selectedRecords.some(
                  (selected) => selected.id === supplier.id,
                );

                return (
                  <tr
                    key={supplier.id}
                    onClick={() => {
                      if (multiple) {
                        handleToggleRow(supplier);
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
                    {/* ROW CHECKBOX */}
                    {multiple && (
                      <td
                        className="p-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleRow(supplier)}
                          className="rounded border-slate-300 dark:border-slate-700 text-emerald-700 accent-emerald-700 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                        />
                      </td>
                    )}

                    <td className="p-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {supplier.supplier_code || "—"}
                    </td>

                    <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {supplier.name}
                    </td>

                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {supplier.paymentterms || "—"}
                    </td>

                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {supplier.email || "—"}
                    </td>

                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {supplier.phone || "—"}
                    </td>

                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {supplier.city || "—"}
                    </td>

                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {supplier.postcode || "—"}
                    </td>

                    <td className="p-2.5 text-slate-600 dark:text-slate-400">
                      {supplier.country || "—"}
                    </td>

                    {/* SINGLE SELECT ACTION */}
                    {!multiple && (
                      <td className="p-2.5 text-center">
                        <Button
                          onClick={(e) => {
                            e.stopPropagation();

                            if (onSelect) {
                              onSelect(supplier);
                            }

                            onClose();
                          }}
                          className="bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold h-7 px-3 text-xs rounded-lg transition"
                        >
                          Select
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* FOOTER */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 sm:flex-row">
          {/* PAGINATION INFO */}
          <div>
            Showing {suppliers.length > 0 ? (page - 1) * limit + 1 : 0} to{" "}
            {Math.min(page * limit, pagination.total)} of{" "}
            {pagination.total} suppliers
          </div>

          <div className="flex items-center gap-4">
            {/* ROWS PER PAGE */}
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

            {/* PAGINATION */}
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setPage((prev) => Math.max(prev - 1, 1))
                }
                disabled={page === 1 || loading}
                className="h-8 px-2"
              >
                <Icon
                  icon="tabler:chevron-left"
                  className="text-base"
                />
              </Button>

              <span className="px-2 font-medium">
                Page {page} of {pagination.totalPages || 1}
              </span>

              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setPage((prev) =>
                    Math.min(
                      prev + 1,
                      pagination.totalPages,
                    ),
                  )
                }
                disabled={
                  page >= pagination.totalPages || loading
                }
                className="h-8 px-2"
              >
                <Icon
                  icon="tabler:chevron-right"
                  className="text-base"
                />
              </Button>
            </div>

            {/* MULTIPLE SELECT ACTIONS */}
            {multiple && (
              <div className="flex items-center gap-2 border-l border-slate-200 dark:border-slate-700 pl-4">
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

