// app/components/energy/sites/components/OptimizerHistoryModal.tsx
// Every change of a site's Optimizer: previous and new value, who changed it and when.

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

type HistoryRow = {
  id: string;
  previous_value: string;
  new_value: string;
  changed_by_name: string;
  changed_at: string;
};

const stamp = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
};

export default function OptimizerHistoryModal({
  siteId,
  siteLabel,
  onClose,
}: {
  siteId: string;
  siteLabel?: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/energy/site/${siteId}/optimizer-history`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Could not load the optimizer history.");
        setRows(Array.isArray(json.data) ? json.data : []);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load the optimizer history.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [siteId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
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
      <div className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon icon="tabler:history" className="h-5 w-5 text-[#b8f5cf]" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold tracking-[0.14em] text-emerald-200/70">Optimizer History</p>
              <h2 className="truncate text-base font-bold text-white">{siteLabel || "Energy Site"}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <Icon icon="tabler:x" className="text-xl" />
          </button>
        </div>

        <div className="min-h-[200px] flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 z-10">
              <tr className="bg-emerald-800 text-xs font-semibold text-white dark:bg-emerald-900">
                <th className="px-3 py-2.5 pl-5">Changed On</th>
                <th className="px-3 py-2.5">Changed By</th>
                <th className="px-3 py-2.5">Previous Optimizer</th>
                <th className="px-3 py-2.5 pr-5">New Optimizer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800 dark:divide-slate-800 dark:text-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-500">
                    <Icon icon="tabler:loader-2" className="mr-1.5 inline h-4 w-4 animate-spin text-emerald-600" />
                    Loading history...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-rose-600">
                    {error}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-500">
                    No optimizer changes recorded yet.
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={r.id} className={i % 2 === 1 ? "bg-slate-50/70 dark:bg-slate-900/40" : ""}>
                    <td className="whitespace-nowrap px-3 py-2.5 pl-5 tabular-nums">{stamp(r.changed_at)}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Icon icon="tabler:user" className="h-4 w-4 text-slate-400" />
                        {r.changed_by_name}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{r.previous_value || "—"}</td>
                    <td className="px-3 py-2.5 pr-5 font-semibold text-emerald-800 dark:text-emerald-300">
                      {r.new_value || <span className="font-normal text-slate-400">(cleared)</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/90 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          <span>
            {rows.length} {rows.length === 1 ? "change" : "changes"} · recorded each time the site is saved with a different optimizer
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:border-emerald-400 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
