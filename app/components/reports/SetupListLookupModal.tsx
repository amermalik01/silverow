// app/components/reports/SetupListLookupModal.tsx
// Multi-select lookup for simple setup lists (buying groups, segments, territories…)
// served by /api/setup/sales/[type]. Same look as the shared lookup modals.

"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

export type SetupListItem = { id: string; name: string; code?: string | null };

type Props = {
  open: boolean;
  title: string;
  icon?: string;
  /** e.g. /api/setup/sales/segments?module=sales */
  endpoint: string;
  selected: SetupListItem[];
  onClose: () => void;
  onApply: (items: SetupListItem[]) => void;
};

export default function SetupListLookupModal({ open, title, icon = "tabler:list", endpoint, selected, onClose, onApply }: Props) {
  const [rows, setRows] = useState<SetupListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Record<string, SetupListItem>>({});

  useEffect(() => {
    if (!open) return;
    setPicked(Object.fromEntries(selected.map((s) => [s.id, s])));
    setSearch("");
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(endpoint, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json().catch(() => []);
        if (!r.ok) throw new Error((json && json.error) || "Could not load the list.");
        return json;
      })
      .then((json) => {
        if (cancelled) return;
        const list = (Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : []) as Record<string, unknown>[];
        setRows(
          list
            .filter((r) => r.id && r.name)
            .map((r) => ({ id: String(r.id), name: String(r.name), code: (r.code as string) ?? null })),
        );
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Could not load the list."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // selected is read when the modal opens only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, endpoint]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || (r.code || "").toLowerCase().includes(q)) : rows;
  }, [rows, search]);

  if (!open) return null;

  const count = Object.keys(picked).length;
  const allOn = filtered.length > 0 && filtered.every((r) => picked[r.id]);

  const toggle = (r: SetupListItem) =>
    setPicked((prev) => {
      const next = { ...prev };
      if (next[r.id]) delete next[r.id];
      else next[r.id] = r;
      return next;
    });

  const toggleAll = () =>
    setPicked((prev) => {
      const next = { ...prev };
      filtered.forEach((r) => {
        if (allOn) delete next[r.id];
        else next[r.id] = r;
      });
      return next;
    });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-emerald-800 to-emerald-700 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <Icon icon={icon} className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold">{title}</h2>
              <p className="text-xs text-emerald-100">Tick one or more, then Apply.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-emerald-50 hover:bg-white/15">
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-100 p-3 dark:border-slate-800">
          <div className="relative">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin text-emerald-600" />
              Loading...
            </p>
          ) : error ? (
            <p className="px-5 py-10 text-center text-sm text-rose-600">{error}</p>
          ) : filtered.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">{rows.length ? "Nothing matches your search." : "Nothing set up yet."}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-emerald-800 text-left text-xs font-semibold text-white dark:bg-emerald-900">
                <tr>
                  <th className="w-10 px-3 py-2.5 text-center">
                    <input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all" className="h-4 w-4 accent-white" />
                  </th>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Code</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => toggle(r)}
                    className={`cursor-pointer transition ${picked[r.id] ? "bg-emerald-50 dark:bg-emerald-950/30" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
                  >
                    <td className="px-3 py-2 text-center">
                      <input type="checkbox" readOnly checked={Boolean(picked[r.id])} className="h-4 w-4 accent-emerald-700" />
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{r.name}</td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-500">{r.code || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/50">
          <button type="button" onClick={() => setPicked({})} className="text-xs font-semibold text-slate-600 hover:text-rose-600 dark:text-slate-300">
            Clear selection
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(Object.values(picked));
                onClose();
              }}
              className="h-9 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900"
            >
              Apply{count ? ` (${count})` : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
