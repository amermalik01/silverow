// app/components/inventory/stock-transfer/transfer-stock/components/TransferAllocationModal.tsx
//
// Stock Transfer › Allocate stock for one line, in the Stock Transfer style.
// Lists the open stock (batches / serials) of the item in the line's From location, with what
// other unposted transfers already hold, and lets the user pick quantities until they equal the
// line quantity. Auto-allocate: oldest received first (FIFO) or earliest expiry first (FEFO).
// A posted (or read-only) transfer shows the allocation that was moved.

"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import type { ST_StockAllocationRecord } from "@/app/components/shared/modals/ST_StockAllocationModal";

type Layer = {
  inbound_entry_id: string;
  location_id: string;
  location_name: string;
  batch_no: string;
  bin_code: string;
  serial_no: string;
  expiry_date: string;
  date_received: string;
  prod_date: string;
  on_hand: number;
  reserved: number;
  available: number;
  unit_cost: number;
};

type Props = {
  open: boolean;
  readOnly: boolean;
  onClose: () => void;
  onSave: (allocations: ST_StockAllocationRecord[]) => void;
  targetQuantity: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  warehouseId: string;
  warehouseName: string;
  locationId: string;
  locationName: string;
  uomName: string;
  transferId?: string | null;
  initialAllocations: ST_StockAllocationRecord[];
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const qtyText = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });
const money = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const showDate = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};

/** Whole-number quantity cell that keeps what is typed. */
function QtyCell({ value, max, disabled, onChange }: { value: number; max: number; disabled?: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    if ((Number(text) || 0) !== (value || 0)) setText(value ? String(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      inputMode="numeric"
      value={text}
      disabled={disabled}
      placeholder="0"
      aria-label="Quantity to allocate"
      onChange={(e) => {
        const raw = e.target.value.replace(/[^0-9]/g, "");
        const n = Math.min(Number(raw) || 0, max);
        setText(raw && n !== Number(raw) ? String(n) : raw);
        onChange(n);
      }}
      className={`h-9 w-24 rounded-lg border px-2.5 text-right text-sm font-semibold tabular-nums outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 dark:bg-slate-950 dark:disabled:bg-slate-900 ${
        value > 0 ? "border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100" : "border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:text-slate-100"
      }`}
    />
  );
}

function Tile({ label, value, sub, tone = "slate" }: { label: string; value: string; sub?: string; tone?: "slate" | "emerald" | "amber" | "rose" }) {
  const tones = {
    slate: "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900",
    emerald: "border-emerald-200 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-900 dark:from-emerald-950/40 dark:to-slate-900",
    amber: "border-amber-200 bg-gradient-to-br from-amber-50 to-white dark:border-amber-900 dark:from-amber-950/40 dark:to-slate-900",
    rose: "border-rose-200 bg-gradient-to-br from-rose-50 to-white dark:border-rose-900 dark:from-rose-950/40 dark:to-slate-900",
  }[tone];
  const text = { slate: "text-slate-900 dark:text-white", emerald: "text-emerald-800 dark:text-emerald-300", amber: "text-amber-800 dark:text-amber-300", rose: "text-rose-700 dark:text-rose-300" }[tone];
  return (
    <div className={`rounded-xl border px-4 py-3 ${tones}`}>
      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">{label}</p>
      <p className={`mt-0.5 truncate text-lg font-bold tabular-nums ${text}`}>
        {value}
        {sub && <span className="ml-1 text-xs font-medium text-slate-500">{sub}</span>}
      </p>
    </div>
  );
}

export default function TransferAllocationModal({
  open,
  readOnly,
  onClose,
  onSave,
  targetQuantity,
  itemId,
  itemCode,
  itemName,
  warehouseId,
  warehouseName,
  locationId,
  locationName,
  uomName,
  transferId,
  initialAllocations,
}: Props) {
  const [layers, setLayers] = useState<Layer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Record<string, number>>({});

  const target = Math.max(0, num(targetQuantity));

  // A read-only transfer shows what was allocated (the stock has moved since)
  useEffect(() => {
    if (!open) return;
    if (readOnly) {
      setLayers(
        initialAllocations.map((a) => ({
          inbound_entry_id: String(a.inbound_entry_id ?? ""),
          location_id: a.location_id,
          location_name: a.location_name || locationName,
          batch_no: a.batch_no || "",
          bin_code: a.bin_code || a.serial_no || "",
          serial_no: a.serial_no || a.bin_code || "",
          expiry_date: a.expiry_date || "",
          date_received: a.date_received || "",
          prod_date: a.prod_date || "",
          on_hand: num(a.quantity),
          reserved: 0,
          available: num(a.quantity),
          unit_cost: num(a.unit_cost),
        })),
      );
      setPicked(Object.fromEntries(initialAllocations.map((a) => [String(a.inbound_entry_id ?? ""), num(a.quantity)])));
      return;
    }

    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ item_id: itemId, warehouse_id: warehouseId, location_id: locationId });
        if (transferId) params.set("transfer_id", transferId);
        const res = await fetch(`/api/inventory/transfer-stock/available-batches?${params.toString()}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Could not load the stock of this location.");
        const list: Layer[] = (json.data ?? []).map((r: Record<string, unknown>) => ({
          inbound_entry_id: String(r.inbound_entry_id ?? r.id ?? ""),
          location_id: String(r.location_id ?? ""),
          location_name: String(r.location_name ?? ""),
          batch_no: String(r.batch_no ?? ""),
          bin_code: String(r.bin_code ?? ""),
          serial_no: String(r.serial_no ?? ""),
          expiry_date: String(r.expiry_date ?? ""),
          date_received: String(r.date_received ?? ""),
          prod_date: String(r.prod_date ?? ""),
          on_hand: num(r.on_hand ?? r.available_quantity),
          reserved: num(r.reserved),
          available: num(r.available_quantity ?? r.available_qty),
          unit_cost: num(r.unit_cost),
        }));
        if (cancelled) return;
        setLayers(list);

        // Keep what was allocated before, as far as it is still available
        const next: Record<string, number> = {};
        let remaining = target;
        for (const a of initialAllocations) {
          const layer = list.find((l) => l.inbound_entry_id === String(a.inbound_entry_id ?? ""));
          if (!layer || remaining <= 0) continue;
          const q = Math.min(num(a.quantity), layer.available - (next[layer.inbound_entry_id] ?? 0), remaining);
          if (q > 0) {
            next[layer.inbound_entry_id] = round((next[layer.inbound_entry_id] ?? 0) + q);
            remaining = round(remaining - q);
          }
        }
        setPicked(next);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the stock of this location.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, readOnly, itemId, warehouseId, locationId, transferId]);

  const allocated = useMemo(() => round(Object.values(picked).reduce((s, q) => s + (q || 0), 0)), [picked]);
  const remaining = round(target - allocated);
  const totalAvailable = useMemo(() => round(layers.reduce((s, l) => s + l.available, 0)), [layers]);
  const allocatedValue = useMemo(() => layers.reduce((s, l) => s + (picked[l.inbound_entry_id] || 0) * l.unit_cost, 0), [layers, picked]);

  const setQty = (layer: Layer, q: number) => {
    const others = allocated - (picked[layer.inbound_entry_id] || 0);
    const value = Math.max(0, Math.min(q, layer.available, round(target - others)));
    setPicked((prev) => {
      const next = { ...prev };
      if (value > 0) next[layer.inbound_entry_id] = value;
      else delete next[layer.inbound_entry_id];
      return next;
    });
  };

  const toggle = (layer: Layer) => {
    if (picked[layer.inbound_entry_id]) setQty(layer, 0);
    else setQty(layer, Math.min(layer.available, Math.max(0, remaining)));
  };

  const autoAllocate = (by: "fifo" | "fefo") => {
    const order = [...layers].sort((a, b) => {
      if (by === "fefo") {
        const ea = a.expiry_date || "9999-12-31";
        const eb = b.expiry_date || "9999-12-31";
        if (ea !== eb) return ea < eb ? -1 : 1;
      }
      return (a.date_received || "") < (b.date_received || "") ? -1 : (a.date_received || "") > (b.date_received || "") ? 1 : 0;
    });
    const next: Record<string, number> = {};
    let left = target;
    for (const l of order) {
      if (left <= 0) break;
      const q = Math.min(l.available, left);
      if (q > 0) {
        next[l.inbound_entry_id] = q;
        left = round(left - q);
      }
    }
    setPicked(next);
  };

  const save = () => {
    if (readOnly || remaining !== 0) return;
    const records: ST_StockAllocationRecord[] = layers
      .filter((l) => (picked[l.inbound_entry_id] || 0) > 0)
      .map((l) => ({
        id: null,
        source_allocation_id: null,
        inbound_entry_id: l.inbound_entry_id,
        location_id: l.location_id || locationId,
        location_name: l.location_name || locationName,
        batch_no: l.batch_no || null,
        bin_code: l.bin_code || null,
        serial_no: l.serial_no || null,
        expiry_date: l.expiry_date || null,
        date_received: l.date_received || null,
        prod_date: l.prod_date || null,
        quantity: picked[l.inbound_entry_id],
        available_quantity: l.available,
        unit_cost: l.unit_cost,
      }));
    onSave(records);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const short = !readOnly && !loading && !error && totalAvailable < target;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Stock allocation">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#11161D]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
              <Icon icon="tabler:box-seam" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">{readOnly ? "Allocated Stock" : "Allocate Stock"}</h2>
              <p className="truncate text-sm text-emerald-800/80 dark:text-emerald-300/80">
                <span className="font-semibold">{itemCode}</span>
                {itemName ? ` · ${itemName}` : ""}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800">
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/40 md:grid-cols-5">
          <div className="col-span-2 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 md:col-span-1">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">From</p>
            <p className="mt-0.5 truncate text-sm font-bold text-slate-900 dark:text-white" title={warehouseName}>
              {warehouseName || "—"}
            </p>
            <p className="truncate text-xs font-medium text-emerald-700 dark:text-emerald-400" title={locationName}>
              <Icon icon="tabler:map-pin" className="mr-0.5 inline h-3.5 w-3.5" />
              {locationName || "—"}
            </p>
          </div>
          <Tile label="Transfer Qty" value={qtyText(target)} sub={uomName} />
          <Tile label={readOnly ? "Moved" : "Available"} value={qtyText(readOnly ? allocated : totalAvailable)} sub={uomName} tone={short ? "rose" : "slate"} />
          <Tile label="Allocated" value={qtyText(allocated)} sub={uomName} tone="emerald" />
          <Tile label="Remaining" value={qtyText(Math.max(0, remaining))} sub={uomName} tone={remaining > 0 ? "amber" : "emerald"} />
        </div>

        {/* Tools */}
        {!readOnly && layers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Auto allocate:</span>
              <button
                type="button"
                onClick={() => autoAllocate("fifo")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-3.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon icon="tabler:sort-ascending" className="h-4 w-4" />
                Oldest first (FIFO)
              </button>
              <button
                type="button"
                onClick={() => autoAllocate("fefo")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-3.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon icon="tabler:calendar-due" className="h-4 w-4" />
                Earliest expiry (FEFO)
              </button>
            </div>
            {allocated > 0 && (
              <button type="button" onClick={() => setPicked({})} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-950/40">
                <Icon icon="tabler:eraser" className="h-4 w-4" />
                Clear
              </button>
            )}
          </div>
        )}

        {/* Stock */}
        <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
          {error && (
            <div role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
              <Icon icon="tabler:alert-circle" className="h-5 w-5 shrink-0" />
              {error}
            </div>
          )}
          {short && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
              <Icon icon="tabler:alert-triangle" className="h-5 w-5 shrink-0" />
              Only {qtyText(totalAvailable)} {uomName} is available in {locationName}. Lower the transfer quantity or choose another From location.
            </div>
          )}

          <table className="w-full min-w-[880px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="bg-emerald-800 text-left text-[13px] font-semibold text-white dark:bg-emerald-900">
                <th className="w-10 rounded-l-lg px-3 py-3 text-center">
                  <span className="sr-only">Pick</span>
                </th>
                <th className="px-3 py-3">Batch No.</th>
                <th className="px-3 py-3">Serial / Bin</th>
                <th className="px-3 py-3">Received</th>
                <th className="px-3 py-3">Expiry</th>
                <th className="px-3 py-3 text-right">{readOnly ? "Quantity" : "On Hand"}</th>
                {!readOnly && <th className="px-3 py-3 text-right" title="Held by other draft transfers">In Other Transfers</th>}
                {!readOnly && <th className="px-3 py-3 text-right">Available</th>}
                <th className="px-3 py-3 text-right">Unit Cost</th>
                <th className="w-32 rounded-r-lg px-3 py-3 text-right">{readOnly ? "Moved" : "Allocate"}</th>
              </tr>
            </thead>
            <tbody>
              {layers.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 8 : 10} className="px-3 py-10 text-center text-sm text-slate-500">
                    <Icon icon={loading ? "tabler:loader-2" : "tabler:package-off"} className={`mx-auto mb-2 h-8 w-8 text-slate-300 ${loading ? "animate-spin" : ""}`} />
                    {loading ? "Loading stock..." : error ? "Stock could not be loaded." : readOnly ? "No allocation was saved for this line." : `No stock of this item in ${locationName}.`}
                  </td>
                </tr>
              ) : (
                layers.map((l) => {
                  const q = picked[l.inbound_entry_id] || 0;
                  const selected = q > 0;
                  const max = Math.min(l.available, round(target - (allocated - q)));
                  return (
                    <tr key={l.inbound_entry_id} className={selected ? "bg-emerald-50/70 dark:bg-emerald-950/20" : "even:bg-slate-50/70 dark:even:bg-slate-900/40"}>
                      <td className="border-b border-slate-100 px-3 py-2 text-center dark:border-slate-800">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={readOnly || (!selected && remaining <= 0)}
                          onChange={() => toggle(l)}
                          aria-label={`Allocate ${l.batch_no || "stock"}`}
                          className="h-4 w-4 accent-emerald-700"
                        />
                      </td>
                      <td className="border-b border-slate-100 px-3 py-2 font-semibold text-slate-900 dark:border-slate-800 dark:text-white">{l.batch_no || "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-700 dark:border-slate-800 dark:text-slate-300">{l.serial_no || l.bin_code || "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-700 dark:border-slate-800 dark:text-slate-300">{showDate(l.date_received)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-700 dark:border-slate-800 dark:text-slate-300">{showDate(l.expiry_date)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-right tabular-nums text-slate-900 dark:border-slate-800 dark:text-white">{qtyText(l.on_hand)}</td>
                      {!readOnly && (
                        <td className={`border-b border-slate-100 px-3 py-2 text-right tabular-nums dark:border-slate-800 ${l.reserved > 0 ? "text-amber-700" : "text-slate-400"}`}>{l.reserved > 0 ? qtyText(l.reserved) : "—"}</td>
                      )}
                      {!readOnly && <td className="border-b border-slate-100 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:border-slate-800 dark:text-emerald-400">{qtyText(l.available)}</td>}
                      <td className="border-b border-slate-100 px-3 py-2 text-right tabular-nums text-slate-700 dark:border-slate-800 dark:text-slate-300">{money(l.unit_cost)}</td>
                      <td className="border-b border-slate-100 px-3 py-1.5 text-right dark:border-slate-800">
                        {readOnly ? (
                          <span className="font-bold tabular-nums text-emerald-800 dark:text-emerald-400">{qtyText(q)}</span>
                        ) : (
                          <QtyCell value={q} max={Math.max(0, max)} disabled={!selected && remaining <= 0} onChange={(n) => setQty(l, n)} />
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3.5 dark:border-slate-800 dark:bg-[#0d1117]">
          <div className="text-sm">
            {readOnly ? (
              <span className="font-medium text-slate-600 dark:text-slate-400">
                Value moved: <span className="font-bold tabular-nums text-slate-900 dark:text-white">{money(allocatedValue)}</span>
              </span>
            ) : remaining > 0 ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                <Icon icon="tabler:info-circle" className="h-4.5 w-4.5" />
                Allocate {qtyText(remaining)} {uomName} more to match the transfer quantity.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <Icon icon="tabler:circle-check-filled" className="h-4.5 w-4.5" />
                Fully allocated · value {money(allocatedValue)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {readOnly ? "Close" : "Cancel"}
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={save}
                disabled={loading || Boolean(error) || remaining !== 0 || target <= 0}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-5 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50"
              >
                <Icon icon="tabler:check" className="h-4.5 w-4.5" />
                Save Allocation
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
