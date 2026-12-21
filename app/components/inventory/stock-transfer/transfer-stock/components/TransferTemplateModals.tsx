// app/components/inventory/stock-transfer/transfer-stock/components/TransferTemplateModals.tsx
// "Save as template" and "Use template" dialogs for Stock Transfer (same look as the General Journal ones).

"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import type { TransferTemplateData } from "../types";

export type TransferTemplate = { id: string; name: string; data: TransferTemplateData; created_at: string; updated_at: string };

const API = "/api/inventory/transfer-stock/templates";

function Shell({
  title,
  icon,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  icon: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[85vh] w-full ${wide ? "max-w-2xl" : "max-w-md"} flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#11161D]`}
      >
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-emerald-800 to-emerald-700 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <Icon icon={icon} className="h-5 w-5" />
            </span>
            <h2 className="text-base font-bold">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-emerald-50 hover:bg-white/15">
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200/90 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/50">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

const btnGhost =
  "h-9 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
const btnPrimary = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50";

/* ------------------------------------------------------------------ */
/* Save as template                                                    */
/* ------------------------------------------------------------------ */

export function SaveTransferTemplateModal({
  open,
  defaultName,
  data,
  routeText,
  onClose,
}: {
  open: boolean;
  defaultName: string;
  data: TransferTemplateData;
  /** "WH01 → WH02", shown in the note. */
  routeText: string;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    fetch(API, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setExisting((j.data || []).map((t: TransferTemplate) => t.name.toLowerCase())))
      .catch(() => setExisting([]));
  }, [open, defaultName]);

  if (!open) return null;

  const overwrite = existing.includes(name.trim().toLowerCase());
  const lineCount = data.lines.filter((l) => l.item_id).length;

  const save = async () => {
    if (!name.trim()) {
      toast.error("Please give the template a name.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), data }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the template.");
      toast.success(`Template "${json.data?.name ?? name.trim()}" saved.`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the template.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Shell
      title="Save as Template"
      icon="tabler:template"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={btnGhost}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={saving || !lineCount} className={btnPrimary}>
            <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={`h-4 w-4 ${saving ? "animate-spin" : ""}`} />
            {overwrite ? "Replace Template" : "Save Template"}
          </button>
        </>
      }
    >
      <div className="space-y-3 p-5">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Template name</span>
          <input
            autoFocus
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void save()}
            placeholder="e.g. Weekly restock to Leeds"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <p className="text-xs text-slate-500">
          Saves the warehouses{routeText ? ` (${routeText})` : ""}, transit method, shipping agent, notes and {lineCount}{" "}
          {lineCount === 1 ? "line" : "lines"} (items, quantities and locations). The date, P.O. No., shipping cost and stock allocations are
          not saved.
        </p>
        {overwrite && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            A template with this name already exists and will be replaced.
          </p>
        )}
        {!lineCount && <p className="text-xs text-rose-600">Choose an item on at least one line first.</p>}
      </div>
    </Shell>
  );
}

/* ------------------------------------------------------------------ */
/* Use template                                                        */
/* ------------------------------------------------------------------ */

export function UseTransferTemplateModal({
  open,
  hasLines,
  warehouseName,
  onClose,
  onUse,
}: {
  open: boolean;
  /** The transfer already has lines: using a template replaces them. */
  hasLines: boolean;
  /** Name of a warehouse by id, for the list. */
  warehouseName: (id: string) => string;
  onClose: () => void;
  onUse: (t: TransferTemplate) => void;
}) {
  const [templates, setTemplates] = useState<TransferTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setConfirmDelete(null);
    setLoading(true);
    fetch(API, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Could not load the templates.");
        return j;
      })
      .then((j) => setTemplates(Array.isArray(j.data) ? j.data : []))
      .catch((e) => toast.error(e instanceof Error ? e.message : "Could not load the templates."))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  const route = (t: TransferTemplate) =>
    [t.data?.warehouse_from_id ? warehouseName(t.data.warehouse_from_id) : "", t.data?.warehouse_to_id ? warehouseName(t.data.warehouse_to_id) : ""]
      .filter(Boolean)
      .join(" → ");

  const q = search.trim().toLowerCase();
  const shown = q ? templates.filter((t) => t.name.toLowerCase().includes(q) || route(t).toLowerCase().includes(q)) : templates;

  const remove = async (t: TransferTemplate) => {
    setDeleting(t.id);
    try {
      const res = await fetch(`${API}/${t.id}`, { method: "DELETE" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Could not delete the template.");
      setTemplates((prev) => prev.filter((x) => x.id !== t.id));
      toast.success(`Template "${t.name}" deleted.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the template.");
    } finally {
      setDeleting(null);
      setConfirmDelete(null);
    }
  };

  return (
    <Shell title="Use a Template" icon="tabler:template" onClose={onClose} wide>
      <div className="border-b border-slate-100 p-3 dark:border-slate-800">
        <div className="relative">
          <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        {hasLines && (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Using a template replaces the warehouses and lines you have now.</p>
        )}
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
          <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin text-emerald-600" />
          Loading templates...
        </p>
      ) : shown.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">
          {templates.length ? "No template matches your search." : "No templates yet. Fill in a transfer and use “Save as Template”."}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((t) => {
            const lines = t.data?.lines || [];
            const qty = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
            return (
              <li key={t.id} className="flex items-center gap-3 px-5 py-3 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                  <Icon icon="tabler:transfer" className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{t.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {route(t) || "No warehouses"} · {lines.length} {lines.length === 1 ? "line" : "lines"}
                    {qty ? ` · ${qty.toLocaleString("en-GB")} units` : ""}
                  </p>
                </div>
                {confirmDelete === t.id ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-500">Delete?</span>
                    <button
                      type="button"
                      onClick={() => void remove(t)}
                      disabled={deleting === t.id}
                      className="h-8 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      Yes
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-semibold dark:border-slate-700">
                      No
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(t.id)}
                      aria-label={`Delete ${t.name}`}
                      title="Delete template"
                      className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    >
                      <Icon icon="tabler:trash" className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUse(t);
                        onClose();
                      }}
                      className={btnPrimary}
                    >
                      Use
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}
