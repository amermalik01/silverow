// app/components/shared/modals/CRMLookupModal.tsx

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { Search, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export type CRMLookupItem = {
  id: string;
  crm_code?: string;
  name: string;
  email?: string;
  phone?: string;
  city?: string;
  postcode?: string;
  country?: string;
  billing_address?: CRMAddress | null;
  shipping_address?: CRMAddress | null;
};

export type CRMAddress = {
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
  onSelect: (crm: CRMLookupItem) => void;
  onSelectMultiple?: (crms: CRMLookupItem[]) => void;
  multiple?: boolean;
};

export default function CRMLookupModal({
  open,
  onClose,
  onSelect,
  onSelectMultiple,
  multiple = false,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [crms, setCrms] = useState<CRMLookupItem[]>([]);
  const [selectedCRMs, setSelectedCRMs] = useState<CRMLookupItem[]>([]);

  const [filters, setFilters] = useState({
    crm_code: "",
    name: "",
    city: "",
    postcode: "",
    email: "",
  });

  const fetchCRMs = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();

      if (filters.crm_code) params.append("crm_code", filters.crm_code);
      if (filters.name) params.append("name", filters.name);
      if (filters.city) params.append("city", filters.city);
      if (filters.postcode) params.append("postcode", filters.postcode);
      if (filters.email) params.append("email", filters.email);

      const res = await fetch(`/api/sales/crm/leads?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load CRM records");

      const json = await res.json();
      setCrms(json.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      fetchCRMs();
      setSelectedCRMs([]); // Reset selection state tracking buffer
    }
  }, [open]);

  const handleToggleRow = (crm: CRMLookupItem) => {
    if (selectedCRMs.some((item) => item.id === crm.id)) {
      setSelectedCRMs((prev) => prev.filter((item) => item.id !== crm.id));
    } else {
      setSelectedCRMs((prev) => [...prev, crm]);
    }
  };

  const handleSelectAllOnPage = () => {
    const allSelected = crms.every((c) =>
      selectedCRMs.some((r) => r.id === c.id),
    );
    if (allSelected) {
      setSelectedCRMs((prev) =>
        prev.filter((r) => !crms.some((c) => c.id === r.id)),
      );
    } else {
      setSelectedCRMs((prev) => {
        const uniqueNew = crms.filter((c) => !prev.some((r) => r.id === c.id));
        return [...prev, ...uniqueNew];
      });
    }
  };

  const handleSubmitBatch = () => {
    if (onSelectMultiple) {
      onSelectMultiple(selectedCRMs);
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
        {/* Header Block Row */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon="tabler:target-arrow" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">CRM</p>
              <h2 className="truncate text-base font-bold text-white">Select CRM Scope Target</h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>

        {/* Filter Input Board */}
        <div className="p-4 border-b border-slate-200/90 bg-emerald-50/40 dark:border-slate-800 dark:bg-emerald-950/10 grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input
            placeholder="CRM Code"
            value={filters.crm_code}
            onChange={(e) =>
              setFilters({ ...filters, crm_code: e.target.value })
            }
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <input
            placeholder="CRM Name"
            value={filters.name}
            onChange={(e) => setFilters({ ...filters, name: e.target.value })}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <input
            placeholder="City"
            value={filters.city}
            onChange={(e) => setFilters({ ...filters, city: e.target.value })}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <input
            placeholder="Postcode"
            value={filters.postcode}
            onChange={(e) =>
              setFilters({ ...filters, postcode: e.target.value })
            }
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <input
            placeholder="Email"
            value={filters.email}
            onChange={(e) => setFilters({ ...filters, email: e.target.value })}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {/* Action Board */}
        <div className="flex justify-end gap-2 border-b border-slate-200/90 px-5 py-2 dark:border-slate-800">
          <Button
            onClick={fetchCRMs}
            className="bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs px-4 py-1.5 rounded-lg flex items-center gap-1 shadow-sm transition"
          >
            <Search className="h-3 w-3" /> Search
          </Button>
          <Button
            onClick={() => {
              setFilters({
                crm_code: "",
                name: "",
                city: "",
                postcode: "",
                email: "",
              });
              setCrms([]);
            }}
            className="border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </Button>
        </div>


        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-left border-collapse text-xs table-fixed">
            <thead className="sticky top-0 z-10 bg-emerald-800 text-emerald-50 dark:bg-emerald-900 font-semibold">
              <tr>
                {multiple && (
                  <th className="p-3 w-12 text-center">
                    <input
                      type="checkbox"
                      checked={
                        crms.length > 0 &&
                        crms.every((c) =>
                          selectedCRMs.some((r) => r.id === c.id),
                        )
                      }
                      onChange={handleSelectAllOnPage}
                      className="rounded border-slate-300 text-emerald-600 h-3.5 w-3.5 cursor-pointer"
                    />
                  </th>
                )}
                <th className="p-3 w-28">Code</th>
                <th className="p-3">CRM Name</th>
                <th className="p-3 w-44">Email</th>
                <th className="p-3 w-32">Phone</th>
                <th className="p-3 w-28">City</th>
                <th className="p-3 w-24">Postcode</th>
                {!multiple && <th className="p-3 text-center w-24">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-[11px] text-slate-700">
              {loading ? (
                <tr>
                  <td
                    colSpan={multiple ? 8 : 7}
                    className="p-10 text-center font-sans font-normal text-slate-400 italic"
                  >
                    Retrieving CRM registries...
                  </td>
                </tr>
              ) : crms.length === 0 ? (
                <tr>
                  <td
                    colSpan={multiple ? 8 : 7}
                    className="p-10 text-center font-sans font-normal text-slate-400 italic"
                  >
                    No active CRM entries match defined filter constraints.
                  </td>
                </tr>
              ) : (
                crms.map((crm) => {
                  const isChecked = selectedCRMs.some(
                    (item) => item.id === crm.id,
                  );
                  return (
                    <tr
                      key={crm.id}
                      onClick={() => multiple && handleToggleRow(crm)}
                      className={`hover:bg-emerald-50/60 transition cursor-pointer ${isChecked ? "bg-emerald-50 dark:bg-emerald-950/30 shadow-[inset_3px_0_0_0_#059669]" : ""}`}
                    >
                      {multiple && (
                        <td
                          className="p-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleRow(crm)}
                            className="rounded border-slate-300 text-emerald-600 h-3.5 w-3.5 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="p-3 font-bold text-slate-900 tracking-tight">
                        {crm.crm_code || "—"}
                      </td>
                      <td className="p-3 font-sans font-medium text-slate-800">
                        {crm.name}
                      </td>
                      <td className="p-3 truncate max-w-[170px] font-sans font-normal">
                        {crm.email || "—"}
                      </td>
                      <td className="p-3">{crm.phone || "—"}</td>
                      <td className="p-3 font-sans font-normal">
                        {crm.city || "—"}
                      </td>
                      <td className="p-3">{crm.postcode || "—"}</td>
                      {!multiple && (
                        <td
                          className="p-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            onClick={() => {
                              onSelect(crm);
                              onClose();
                            }}
                            className="bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg shadow-sm transition"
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

    
        {multiple && (
          <div className="flex items-center justify-between border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="text-[11px] font-sans font-medium text-slate-500">
              <span className="mr-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-bold text-emerald-800">
                {selectedCRMs.length} selected
              </span>
              across target report payload array profiles
            </div>
            <div className="flex gap-2">
              <Button
                onClick={handleSubmitBatch}
                disabled={selectedCRMs.length === 0}
                variant="save"
                // className="bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs px-4 py-1.5 rounded-lg shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Add Selection
              </Button>
              <Button
                onClick={onClose}
                variant="cancel"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
