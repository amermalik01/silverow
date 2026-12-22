// app/components/fixed-assets/revaluations/AssetMultiSelectModal.tsx
// Pick several fixed assets at once (Revaluation › Select Assets). Disposed assets are left out;
// assets already on the revaluation are shown as added.

"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import type { FaAssetListRow } from "@/types/fixed-asset";
import { AssetStatusBadge, CategoryChip, btnPrimary, btnSecondary, faFetch, inputClass, type FaMoney } from "../faUi";

export default function AssetMultiSelectModal({
  open,
  onClose,
  onSelect,
  existing,
  money,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (assets: FaAssetListRow[]) => void;
  /** Asset ids already on the document. */
  existing: Set<string>;
  money: FaMoney;
}) {
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<FaAssetListRow[]>([]);
  const [picked, setPicked] = useState<Map<string, FaAssetListRow>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) setPicked(new Map());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      faFetch<{ data: FaAssetListRow[] }>("/api/fixed-assets/assets/listing", {
        method: "POST",
        body: JSON.stringify({ page: 1, pageSize: 100, search, register: { excludeDisposed: true } }),
      })
        .then((r) => alive && setRows(r.data))
        .catch((e) => alive && setError(e instanceof Error ? e.message : "Could not load assets."))
        .finally(() => alive && setLoading(false));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, search]);

  const selectable = useMemo(() => rows.filter((r) => !existing.has(r.id)), [rows, existing]);
  const allPicked = selectable.length > 0 && selectable.every((r) => picked.has(r.id));

  const toggle = (r: FaAssetListRow) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(r.id)) next.delete(r.id);
      else next.set(r.id, r);
      return next;
    });

  const toggleAll = () =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (allPicked) selectable.forEach((r) => next.delete(r.id));
      else selectable.forEach((r) => next.set(r.id, r));
      return next;
    });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:building-warehouse" className="text-2xl text-emerald-600" />
            Select Assets to Revalue
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700" title="Close">
            <Icon icon="tabler:x" className="text-xl" />
          </button>
        </div>
        <div className="border-b border-slate-100 p-3 dark:border-slate-800">
          <div className="relative">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search asset no., name, serial or registration..."
              className={`${inputClass} pl-8`}
            />
          </div>
        </div>
        <div className="min-h-[220px] flex-1 overflow-y-auto">
          {error && <p className="p-4 text-sm text-rose-700">{error}</p>}
          {loading && rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">Loading...</p>
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">No assets found.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="w-10 px-4 py-2">
                    <input type="checkbox" checked={allPicked} onChange={toggleAll} className="h-4 w-4 accent-emerald-700" aria-label="Select all" />
                  </th>
                  <th className="px-3 py-2">Asset</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Location</th>
                  <th className="px-3 py-2 text-right">Book Value</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => {
                  const added = existing.has(r.id);
                  const checked = added || picked.has(r.id);
                  return (
                    <tr
                      key={r.id}
                      onClick={() => !added && toggle(r)}
                      className={added ? "opacity-60" : `cursor-pointer ${checked ? "bg-emerald-50/70 dark:bg-emerald-950/20" : "hover:bg-emerald-50/50 dark:hover:bg-slate-800/50"}`}
                    >
                      <td className="px-4 py-2" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={checked} disabled={added} onChange={() => toggle(r)} className="h-4 w-4 accent-emerald-700" />
                      </td>
                      <td className="px-3 py-2">
                        <span className="block font-semibold text-emerald-800 dark:text-emerald-400">{r.asset_no}</span>
                        <span className="block max-w-[260px] truncate text-xs text-slate-500">{r.name}</span>
                      </td>
                      <td className="px-3 py-2">
                        <CategoryChip name={r.category_name} icon={r.category_icon} />
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{r.location_name ?? "—"}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">{money.precise(r.net_book_value)}</td>
                      <td className="px-3 py-2">{added ? <span className="text-xs font-semibold text-emerald-700">Added</span> : <AssetStatusBadge status={r.status} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            <span className="font-bold text-slate-900 dark:text-white">{picked.size}</span> selected
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Cancel
            </button>
            <button type="button" disabled={!picked.size} onClick={() => onSelect([...picked.values()])} className={btnPrimary}>
              <Icon icon="tabler:plus" />
              Add {picked.size || ""} Asset{picked.size === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
