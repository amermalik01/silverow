// app/components/hr/shared/HrLookupManager.tsx
//
// Shared themed manager for simple HR lookups (departments, designations):
// add / edit form card, search, status chips and an emerald-header table.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";

export type HrLookupRow = {
  id: string;
  code?: string;
  name: string;
  description?: string;
  status?: string;
};

type Props = {
  /** e.g. "/api/hr/departments" */
  endpoint: string;
  /** Singular label, e.g. "Department" */
  label: string;
  icon: string;
  /** Show the status (active / inactive) field and column. */
  withStatus?: boolean;
};

const inputClass =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

export default function HrLookupManager({ endpoint, label, icon, withStatus = false }: Props) {
  const [rows, setRows] = useState<HrLookupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("active");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [deleteRow, setDeleteRow] = useState<HrLookupRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(endpoint);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
      const list = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
      setRows(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not load ${label.toLowerCase()}s.`);
    } finally {
      setLoading(false);
    }
  }, [endpoint, label]);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setStatus("active");
    setFormError(null);
  };

  const save = async () => {
    if (!name.trim()) {
      setFormError(`Please enter a ${label.toLowerCase()} name.`);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: Record<string, string> = { name: name.trim(), description: description.trim() };
      if (withStatus) payload.status = status;
      const res = await fetch(editingId ? `${endpoint}/${editingId}` : endpoint, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Could not save the ${label.toLowerCase()}.`);
      resetForm();
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : `Could not save the ${label.toLowerCase()}.`);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteRow) return;
    try {
      const res = await fetch(`${endpoint}/${deleteRow.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Could not delete the ${label.toLowerCase()}.`);
      if (editingId === deleteRow.id) resetForm();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not delete the ${label.toLowerCase()}.`);
    } finally {
      setDeleteRow(null);
    }
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (withStatus && statusFilter !== "all" && (r.status || "active") !== statusFilter) return false;
      if (!term) return true;
      return [r.code, r.name, r.description].filter(Boolean).some((v) => String(v).toLowerCase().includes(term));
    });
  }, [rows, search, statusFilter, withStatus]);

  const pill = (active: boolean) =>
    `rounded-lg px-3 py-1.5 transition-all duration-200 ${
      active
        ? "bg-[#d5e2d2] font-semibold text-[#36543b] shadow-sm dark:bg-[#45634a] dark:text-white"
        : "text-[#6b806c] hover:bg-[#e1eadf] hover:text-[#36543b] dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
    }`;

  const colCount = withStatus ? 5 : 4;

  return (
    <div className="space-y-5">
      {/* Form card */}
      <section className="rounded-2xl border border-slate-200/90 bg-gradient-to-b from-emerald-50/50 to-white p-5 shadow-2xs dark:border-slate-800 dark:from-emerald-950/15 dark:to-[#11161D]">
        <div className="-mx-5 -mt-5 mb-4 flex items-center justify-between rounded-t-2xl border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50/60 px-5 py-3 dark:border-emerald-900/50 dark:from-emerald-950/40 dark:to-teal-950/20">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
              <Icon icon={editingId ? "tabler:edit" : "tabler:plus"} className="h-5 w-5" />
            </span>
            {editingId ? `Edit ${label}` : `New ${label}`}
          </h2>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
              Cancel edit
            </button>
          )}
        </div>

        {formError && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            <Icon icon="tabler:alert-circle" className="h-4 w-4" />
            {formError}
          </div>
        )}

        <div className={`grid grid-cols-1 items-end gap-4 ${withStatus ? "md:grid-cols-[1fr_1.5fr_160px_auto]" : "md:grid-cols-[1fr_1.5fr_auto]"}`}>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Name <span className="text-red-500">*</span>
            </label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${label} name`} className={inputClass} maxLength={120} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={inputClass} maxLength={255} />
          </div>
          {withStatus && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm hover:bg-emerald-900 disabled:opacity-60"
          >
            <Icon icon={saving ? "tabler:loader-2" : editingId ? "tabler:device-floppy" : "tabler:plus"} className={`h-4 w-4 ${saving ? "animate-spin" : ""}`} />
            {saving ? "Saving…" : editingId ? "Update" : "Create"}
          </button>
        </div>
      </section>

      {/* Table card */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-4 py-3 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-md">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}s…`}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {withStatus && (
              <div className="flex items-center gap-1 rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 dark:border-slate-700 dark:bg-slate-800">
                {(["all", "active", "inactive"] as const).map((s) => (
                  <button key={s} type="button" onClick={() => setStatusFilter(s)} className={pill(statusFilter === s)}>
                    {s === "all" ? "All" : s === "active" ? "Active" : "Inactive"}
                  </button>
                ))}
              </div>
            )}
            <span className="tabular-nums text-slate-500">{filtered.length} of {rows.length}</span>
          </div>
        </div>

        <table className="w-full table-fixed text-left text-sm">
          <thead>
            <tr className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
              <th className="w-[14%] px-4 py-3 text-[12px] font-semibold">Code</th>
              <th className="w-[26%] px-4 py-3 text-[12px] font-semibold">Name</th>
              <th className="px-4 py-3 text-[12px] font-semibold">Description</th>
              {withStatus && <th className="w-[12%] px-4 py-3 text-[12px] font-semibold">Status</th>}
              <th className="w-[110px] px-4 py-3 text-center text-[12px] font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {loading && rows.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`sk-${i}`} className="animate-pulse">
                  {Array.from({ length: colCount }).map((__, j) => (
                    <td key={j} className="px-4 py-4"><div className="h-3 rounded bg-slate-200/80 dark:bg-slate-800" /></td>
                  ))}
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-10 text-center">
                  <div className="flex flex-col items-center gap-2 text-sm text-red-600 dark:text-red-400">
                    <Icon icon="tabler:alert-triangle" className="h-6 w-6" />
                    {error}
                    <button type="button" onClick={load} className="mt-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900">
                      Try again
                    </button>
                  </div>
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-12 text-center">
                  <div className="flex flex-col items-center gap-2 text-sm text-slate-500">
                    <Icon icon={icon} className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                    {rows.length === 0 ? `No ${label.toLowerCase()}s yet.` : "Nothing matches your search."}
                  </div>
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const active = (row.status || "active") === "active";
                return (
                  <tr key={row.id} className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${editingId === row.id ? "bg-emerald-50/70 dark:bg-emerald-950/30" : ""}`}>
                    <td className="truncate px-4 py-2.5 font-mono text-xs font-semibold text-slate-600 dark:text-slate-400">{row.code || "—"}</td>
                    <td className="px-4 py-2.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                          <Icon icon={icon} className="h-4 w-4" />
                        </span>
                        <span className="truncate font-semibold text-slate-900 dark:text-slate-100">{row.name}</span>
                      </span>
                    </td>
                    <td className="truncate px-4 py-2.5 text-slate-600 dark:text-slate-400">{row.description || "—"}</td>
                    {withStatus && (
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${active ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400" : "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
                          {active ? "Active" : "Inactive"}
                        </span>
                      </td>
                    )}
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditingId(row.id);
                            setName(row.name || "");
                            setDescription(row.description || "");
                            setStatus(row.status || "active");
                            setFormError(null);
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900"
                        >
                          <Icon icon="tabler:edit" className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          onClick={() => setDeleteRow(row)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-400 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-900"
                        >
                          <Icon icon="tabler:trash" className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      <GeneralConfirmModal
        isOpen={!!deleteRow}
        title={`Delete ${label.toLowerCase()}?`}
        message={deleteRow ? `"${deleteRow.name}" will be deleted. This cannot be undone.` : ""}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteRow(null)}
      />
    </div>
  );
}
