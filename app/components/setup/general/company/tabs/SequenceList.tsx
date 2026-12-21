// app/components/setup/general/company/tabs/SequenceList.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import {
  EmptyState,
  ListToolbar,
  iconButtonClass,
  inputClass,
  tableHeadRowClass,
  tableRowClass,
  tableWrapClass,
} from "./setupKit";

type Sequence = {
  id: string;
  module: string;
  display_name: string;
  prefix: string;
  current_value: number;
  padding: number;
};

/** What the next number will look like, e.g. "SO-000124" */
const preview = (prefix: string, value: number, padding: number) =>
  `${prefix || ""}${String(Math.max(0, value) + 1).padStart(Math.max(0, padding || 0), "0")}`;

export default function SequenceList() {
  const [data, setData] = useState<Sequence[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [prefix, setPrefix] = useState("");
  const [padding, setPadding] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [nextNo, setNextNo] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/setup/sequences");
      const json = await res.json();
      setData(Array.isArray(json) ? json : json.sequences || []);
    } catch (err) {
      console.error("Failed to load sequences:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const edit = (row: Sequence) => {
    setEditingId(row.id);
    setPrefix(row.prefix || "");
    setPadding(String(row.padding ?? ""));
    setDisplayName(row.display_name || "");
    setNextNo(String((Number(row.current_value) || 0) + 1));
  };

  const cancel = () => {
    setEditingId(null);
    setPrefix("");
    setPadding("");
    setDisplayName("");
    setNextNo("");
  };

  const update = async () => {
    if (!editingId) return;
    const pad = Number(padding);
    if (!displayName.trim()) {
      toast.error("Name is required.");
      return;
    }
    if (!Number.isInteger(pad) || pad < 0 || pad > 12) {
      toast.error("Padding must be a whole number between 0 and 12.");
      return;
    }
    const row = data.find((r) => r.id === editingId);
    const used = Number(row?.current_value) || 0;
    const next = Number(nextNo);
    if (!Number.isInteger(next) || next < 1) {
      toast.error("Next No. must be a whole number of 1 or more.");
      return;
    }
    if (next <= used) {
      toast.error(`Numbers up to ${used} are already used. Next No. must be ${used + 1} or higher.`);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/setup/sequences/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prefix,
          padding: pad,
          display_name: displayName.trim(),
          ...(next !== used + 1 ? { next_number: next } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Failed to update the sequence.");
      toast.success("Module code updated.");
      cancel();
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update the sequence.");
    } finally {
      setSaving(false);
    }
  };

  const term = search.toLowerCase();
  const rows = data.filter(
    (r) =>
      r.display_name?.toLowerCase().includes(term) ||
      r.module?.toLowerCase().includes(term) ||
      r.prefix?.toLowerCase().includes(term),
  );

  return (
    <div className="space-y-4">
      <ListToolbar
        search={search}
        onSearch={setSearch}
        placeholder="Search modules..."
        count={data.length}
      />

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
      ) : rows.length === 0 ? (
        <EmptyState icon="tabler:hash" text={search ? "No modules match your search." : "No numbering sequences configured."} />
      ) : (
        <div className={tableWrapClass}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="w-32 px-3 py-2.5">Prefix</th>
                  <th className="w-28 px-3 py-2.5 text-right">Last Used</th>
                  <th className="w-28 px-3 py-2.5">Padding</th>
                  <th className="px-3 py-2.5">Next No.</th>
                  <th className="w-28 px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isEditing = editingId === row.id;
                  const next = isEditing
                    ? preview(prefix, (Number(nextNo) || row.current_value + 1) - 1, Number(padding))
                    : preview(row.prefix, row.current_value, row.padding);

                  return (
                    <tr
                      key={row.id}
                      className={`${tableRowClass} ${isEditing ? "bg-emerald-50/40 dark:bg-emerald-950/20" : ""}`}
                    >
                      <td className="px-4 py-2">
                        {isEditing ? (
                          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} autoFocus />
                        ) : (
                          <div>
                            <p className="font-semibold text-black dark:text-slate-100">{row.display_name}</p>
                            <p className="font-mono text-[11px] text-slate-400">{row.module}</p>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {isEditing ? (
                          <input value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} className={`${inputClass} font-mono uppercase`} />
                        ) : (
                          <span className="font-mono text-slate-700 dark:text-slate-300">{row.prefix || "—"}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.current_value}
                      </td>
                      <td className="px-3 py-2">
                        {isEditing ? (
                          <input type="number" min={0} max={12} value={padding} onChange={(e) => setPadding(e.target.value)} className={`${inputClass} tabular-nums`} />
                        ) : (
                          <span className="tabular-nums text-slate-700 dark:text-slate-300">{row.padding}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {isEditing && (
                            <input
                              type="number"
                              min={row.current_value + 1}
                              value={nextNo}
                              onChange={(e) => setNextNo(e.target.value)}
                              title="Number the series continues from (can only move forward)"
                              className={`${inputClass} w-24 tabular-nums`}
                            />
                          )}
                          <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-400">
                            {next}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex justify-end gap-1">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void update()}
                                disabled={saving}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60"
                                title="Save"
                              >
                                <Icon icon={saving ? "svg-spinners:180-ring-with-bg" : "tabler:check"} className="h-4 w-4" />
                              </button>
                              <button type="button" onClick={cancel} disabled={saving} className={iconButtonClass} title="Cancel">
                                <Icon icon="tabler:x" className="h-4 w-4" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => edit(row)}
                              disabled={Boolean(editingId)}
                              className={`${iconButtonClass} disabled:opacity-30`}
                              title="Edit"
                            >
                              <Icon icon="tabler:pencil" className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
