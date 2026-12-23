// app/components/migration/MigrationPreview.tsx
// Import preview: each row as it will be added (resolved names, cost, VAT and amounts),
// or its errors. Row numbers are the rows of the user's spreadsheet.

"use client";

import { Icon } from "@iconify/react";

export type PreviewLine = {
  line_type: "ITEM" | "GL_ACCOUNT";
  item_code?: string;
  item_name?: string | null;
  account_code?: string;
  account_name?: string | null;
  description?: string;
  warehouse_code?: string;
  warehouse_name?: string | null;
  location_name?: string | null;
  quantity?: number;
  unit_cost?: number;
  unit_cost_source?: "file" | "item";
  discount_type?: "PERCENT" | "FIXED";
  discount_value?: number;
  vat_percent?: number;
  vat_source?: "file" | "setup" | "none";
  net_amount?: number;
  gross_amount?: number;
};

export type PreviewRow = {
  row: number;
  success: boolean;
  errors: string[];
  data?: PreviewLine;
  raw?: Record<string, unknown>;
};

const money = (n?: number) => (Number(n) || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Code from the raw row when the line could not be resolved. */
function rawCode(raw?: Record<string, unknown>) {
  if (!raw) return "";
  for (const [k, v] of Object.entries(raw)) {
    const key = k.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (["itemcode", "itemno", "sku", "glaccountcode", "accountcode"].includes(key) && v) return String(v);
  }
  return "";
}

export default function MigrationPreview({ rows }: { rows: PreviewRow[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
      <div className="max-h-[46vh] overflow-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <tr>
              <th className="px-3 py-2">Row</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Item / Account</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Warehouse / Location</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2 text-right">Unit Cost</th>
              <th className="px-3 py-2 text-right">Discount</th>
              <th className="px-3 py-2 text-right">VAT %</th>
              <th className="px-3 py-2 text-right">Net Amount</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => {
              const d = r.data;
              const isItem = (d?.line_type ?? "ITEM") === "ITEM";
              return (
                <tr key={r.row} className={r.success ? "" : "bg-rose-50/60 dark:bg-rose-950/20"}>
                  <td className="px-3 py-2 text-xs text-slate-500">{r.row}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        isItem ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-sky-700"
                      }`}
                    >
                      {isItem ? "Item" : "G/L"}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="block font-semibold text-slate-900 dark:text-slate-100">{(isItem ? d?.item_code : d?.account_code) || rawCode(r.raw) || "—"}</span>
                    <span className="block max-w-[180px] truncate text-xs text-slate-500">{(isItem ? d?.item_name : d?.account_name) || ""}</span>
                  </td>
                  <td className="max-w-[200px] truncate px-3 py-2 text-slate-700 dark:text-slate-300" title={d?.description}>
                    {d?.description || "—"}
                  </td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                    {isItem ? (
                      <>
                        <span className="block">{d?.warehouse_code || "—"}</span>
                        {d?.location_name && <span className="block text-xs text-slate-500">{d.location_name}</span>}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{d?.quantity ?? "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {d?.unit_cost !== undefined ? money(d.unit_cost) : "—"}
                    {d?.unit_cost_source === "item" && <span className="block text-[10px] text-slate-400">item cost</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {d?.discount_value ? (d.discount_type === "FIXED" ? money(d.discount_value) : `${d.discount_value}%`) : "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {d?.vat_percent !== undefined ? `${d.vat_percent}%` : "—"}
                    {d?.vat_source === "setup" && <span className="block text-[10px] text-slate-400">VAT setup</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{d?.net_amount !== undefined ? money(d.net_amount) : "—"}</td>
                  <td className="px-3 py-2">
                    {r.success ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <Icon icon="tabler:circle-check" /> Ready
                      </span>
                    ) : (
                      <ul className="space-y-0.5 text-xs text-rose-700">
                        {r.errors.map((e) => (
                          <li key={e} className="flex gap-1">
                            <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0" />
                            {e}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
