// app/components/setup/posting/InventorySystemSetup.tsx
//
// Setup › Inventory: inventory system (perpetual / periodic), the company costing method
// (one method for all items; changes after stock has moved take effect at the next
// financial year), and — for periodic companies — the closing stock valuation.

"use client";

import { useCallback, useEffect, useState } from "react";

type InventoryCostingMethod = "FIFO" | "LIFO" | "WEIGHTED_AVERAGE" | "STANDARD";
type InventorySystem = "PERPETUAL" | "PERIODIC";

type InventorySetup = {
  inventory_system: InventorySystem;
  costing_method: InventoryCostingMethod;
  pending_costing_method: InventoryCostingMethod | null;
  pending_costing_effective_date: string | null;
  has_stock_movements: boolean;
  next_financial_year_start: string | null;
};

type ClosingRow = {
  inventory_account_id: string;
  inventory_account_code: string | null;
  inventory_account_name: string | null;
  change_account_code: string | null;
  change_account_name: string | null;
  items: number;
  stock_value: number;
  gl_balance: number;
  adjustment: number;
};

type ClosingPreview = {
  as_of_date: string;
  rows: ClosingRow[];
  total_stock_value: number;
  total_gl_balance: number;
  total_adjustment: number;
  last_run: { as_of_date: string; adjustment: number; posted_at: string } | null;
};

const DEFAULT_SETUP: InventorySetup = {
  inventory_system: "PERIODIC",
  costing_method: "FIFO",
  pending_costing_method: null,
  pending_costing_effective_date: null,
  has_stock_movements: false,
  next_financial_year_start: null,
};

const INVENTORY_SYSTEM_OPTIONS: { value: InventorySystem; label: string; hint: string }[] = [
  {
    value: "PERPETUAL",
    label: "Perpetual Inventory",
    hint: "Every receipt, shipment, return and adjustment posts to the inventory, GRNI and COGS accounts as it happens.",
  },
  {
    value: "PERIODIC",
    label: "Periodic Inventory",
    hint: "Stock quantities and costs are tracked; purchases are expensed when invoiced and the inventory account is set to the closing stock value at period end.",
  },
];

const COSTING_OPTIONS: { value: InventoryCostingMethod; label: string }[] = [
  { value: "FIFO", label: "First In, First Out (FIFO)" },
  { value: "LIFO", label: "Last In, First Out (LIFO)" },
  { value: "WEIGHTED_AVERAGE", label: "Weighted Average" },
  { value: "STANDARD", label: "Standard Costing" },
];

const methodLabel = (m: string | null) => COSTING_OPTIONS.find((o) => o.value === m)?.label ?? m ?? "";
const today = () => new Date().toISOString().slice(0, 10);
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function InventorySystemSetup() {
  const [setup, setSetup] = useState<InventorySetup>(DEFAULT_SETUP);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [closingDate, setClosingDate] = useState(today());
  const [closing, setClosing] = useState<ClosingPreview | null>(null);
  const [closingBusy, setClosingBusy] = useState(false);

  const applySetup = (data: Partial<InventorySetup>) =>
    setSetup({
      inventory_system: data.inventory_system ?? DEFAULT_SETUP.inventory_system,
      costing_method: data.costing_method ?? DEFAULT_SETUP.costing_method,
      pending_costing_method: data.pending_costing_method ?? null,
      pending_costing_effective_date: data.pending_costing_effective_date ?? null,
      has_stock_movements: Boolean(data.has_stock_movements),
      next_financial_year_start: data.next_financial_year_start ?? null,
    });

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError("");
        const response = await fetch("/api/setup/posting/inventory-system", { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Failed to load inventory setup.");
        applySetup(data);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Unable to load inventory setup.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  async function save(body: Record<string, unknown>) {
    if (loading || saving) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/setup/posting/inventory-system", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Failed to save inventory setup.");
      applySetup(data);
      setSuccess(data.message ?? "Inventory setup saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save inventory setup.");
    } finally {
      setSaving(false);
    }
  }

  const loadClosing = useCallback(async () => {
    setClosingBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/inventory/closing-valuation?as_of_date=${encodeURIComponent(closingDate)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Failed to value the closing stock.");
      setClosing(data.data);
    } catch (err) {
      setClosing(null);
      setError(err instanceof Error ? err.message : "Failed to value the closing stock.");
    } finally {
      setClosingBusy(false);
    }
  }, [closingDate]);

  async function postClosing() {
    if (!closing) return;
    if (!window.confirm(`Post the closing stock adjustment of ${money(closing.total_adjustment)} at ${closing.as_of_date}?`)) return;
    setClosingBusy(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/inventory/closing-valuation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ as_of_date: closing.as_of_date }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Failed to post the closing stock valuation.");
      setSuccess(
        data.data?.journal_id
          ? `Closing stock valuation posted at ${closing.as_of_date}.`
          : "The inventory accounts already match the closing stock value: nothing to post.",
      );
      await loadClosing();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post the closing stock valuation.");
    } finally {
      setClosingBusy(false);
    }
  }

  const disabled = loading || saving;
  const systemLocked = setup.has_stock_movements;
  const pendingDue =
    !!setup.pending_costing_effective_date && today() >= setup.pending_costing_effective_date;

  return (
    <div className="space-y-3 text-slate-900 dark:text-white">
      {/* Inventory System */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-semibold">Inventory System</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {INVENTORY_SYSTEM_OPTIONS.map((option) => (
            <label
              key={option.value}
              className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${
                setup.inventory_system === option.value
                  ? "border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/20"
                  : "border-slate-200 dark:border-slate-700"
              } ${systemLocked && setup.inventory_system !== option.value ? "opacity-60" : ""}`}
            >
              <input
                type="radio"
                name="inventory_system"
                value={option.value}
                checked={setup.inventory_system === option.value}
                disabled={disabled || systemLocked}
                onChange={() => save({ inventory_system: option.value })}
                className="mt-0.5 h-4 w-4 accent-emerald-700"
              />
              <span>
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{option.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {systemLocked && (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Locked: the company already has stock movements posted under this system.
          </p>
        )}
      </section>

      {/* Inventory Costing Method */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-semibold">Inventory Costing Method</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Every item of the company is valued by this method.
          {setup.has_stock_movements
            ? ` A change takes effect at the start of the next financial year${
                setup.next_financial_year_start ? ` (${setup.next_financial_year_start})` : ""
              }, when the stock is revalued to the new method.`
            : " It can be changed freely until the first stock movement."}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-4">
          {COSTING_OPTIONS.map((option) => {
            const isCurrent = setup.costing_method === option.value;
            const isPending = setup.pending_costing_method === option.value;
            return (
              <label key={option.value} className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
                <input
                  type="radio"
                  name="costing_method"
                  value={option.value}
                  checked={isPending || (!setup.pending_costing_method && isCurrent)}
                  disabled={disabled}
                  onChange={() => save({ costing_method: option.value })}
                  className="h-4 w-4 accent-emerald-700"
                />
                <span className="text-sm">
                  {option.label}
                  {isCurrent && setup.pending_costing_method && (
                    <span className="ml-1 text-xs text-slate-500">(current)</span>
                  )}
                </span>
              </label>
            );
          })}
        </div>

        {setup.pending_costing_method && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              Scheduled: <strong>{methodLabel(setup.pending_costing_method)}</strong> from{" "}
              <strong>{setup.pending_costing_effective_date}</strong>. Until then items keep{" "}
              {methodLabel(setup.costing_method)}.
              {pendingDue && " Stock movements on or after that date wait until the change is applied."}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => save({ costing_method: setup.costing_method })}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 disabled:opacity-50"
              >
                Cancel change
              </button>
              <button
                type="button"
                disabled={disabled || !pendingDue}
                title={pendingDue ? "" : `Available from ${setup.pending_costing_effective_date}`}
                onClick={() => {
                  if (window.confirm(`Apply ${methodLabel(setup.pending_costing_method)} now? Stock in hand is revalued to the new method.`)) {
                    save({ apply_pending_costing: true });
                  }
                }}
                className="rounded-md bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Apply now
              </button>
            </span>
          </div>
        )}
      </section>

      {/* Closing stock valuation (periodic) */}
      {setup.inventory_system === "PERIODIC" && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold">Closing Stock Valuation</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            At the end of a period, bring the inventory account(s) to the value of the stock on hand. The difference
            goes to the change-in-inventory (COGS) account of each item.
          </p>

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Closing date</span>
              <input
                type="date"
                value={closingDate}
                onChange={(e) => {
                  setClosingDate(e.target.value);
                  setClosing(null);
                }}
                className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <button
              type="button"
              disabled={closingBusy || !closingDate}
              onClick={loadClosing}
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
            >
              {closingBusy ? "Valuing…" : "Value stock"}
            </button>
            {closing && (
              <button
                type="button"
                disabled={closingBusy || Math.abs(closing.total_adjustment) < 0.01}
                onClick={postClosing}
                className="h-9 rounded-md bg-emerald-800 px-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                Post adjustment
              </button>
            )}
          </div>

          {closing && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
                  <tr>
                    <th className="px-3 py-2">Inventory account</th>
                    <th className="px-3 py-2">Change account</th>
                    <th className="px-3 py-2 text-right">Items</th>
                    <th className="px-3 py-2 text-right">Stock value</th>
                    <th className="px-3 py-2 text-right">GL balance</th>
                    <th className="px-3 py-2 text-right">Adjustment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {closing.rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                        No stock movements up to this date.
                      </td>
                    </tr>
                  ) : (
                    closing.rows.map((r) => (
                      <tr key={`${r.inventory_account_id}-${r.change_account_code}`}>
                        <td className="px-3 py-2">
                          {r.inventory_account_code} {r.inventory_account_name}
                        </td>
                        <td className="px-3 py-2">
                          {r.change_account_code} {r.change_account_name}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.items}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(r.stock_value)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(r.gl_balance)}</td>
                        <td className={`px-3 py-2 text-right font-semibold tabular-nums ${r.adjustment < 0 ? "text-rose-700" : "text-emerald-800"}`}>
                          {money(r.adjustment)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold dark:bg-slate-800/50">
                  <tr>
                    <td className="px-3 py-2" colSpan={3}>
                      Total
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(closing.total_stock_value)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(closing.total_gl_balance)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(closing.total_adjustment)}</td>
                  </tr>
                </tfoot>
              </table>
              {closing.last_run && (
                <p className="mt-2 text-xs text-slate-500">
                  Last closing valuation: {closing.last_run.as_of_date} (adjustment {money(closing.last_run.adjustment)}).
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {loading && (
        <p className="text-sm text-slate-500" role="status">
          Loading inventory settings...
        </p>
      )}
      {saving && (
        <p className="text-sm text-slate-500" role="status">
          Saving changes...
        </p>
      )}
      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="text-sm text-green-600" role="status">
          {success}
        </p>
      )}
    </div>
  );
}
