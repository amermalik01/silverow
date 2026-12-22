// app/components/shared/ListExportButton.tsx
// Export button for list pages (items, parties, ...): posts the list's last search / filters / sort
// to an export endpoint (which checks the Export permission) and saves the rows as Excel or CSV.
// Every matching row is exported with the table's visible columns, in the same order.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format } from "date-fns";
import * as XLSX from "xlsx";
import { toast } from "sonner";

import type { ColumnConfig, FetchParams } from "@/types/table";

type Props = {
  /** Export API, e.g. /api/inventory/items/export. */
  endpoint: string;
  /** Extra fields sent with the list parameters, e.g. { role: "is_customer" }. */
  extraBody?: Record<string, unknown>;
  title: string;
  moduleKey: string;
  /** The list's last search / filter / sort (from the table). */
  getParams: () => FetchParams | null;
  /** The table's column setup (visible columns and order). */
  getColumns: () => Promise<ColumnConfig[]>;
};

type Row = Record<string, unknown>;

/** Columns that only hold buttons or links on screen. */
const SKIP = new Set(["actions", "action", "select", "checkbox"]);

function cellValue(row: Row, col: ColumnConfig): string | number {
  const v = row[col.columnKey];
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (col.dataType === "number") {
    const n = Number(v);
    return Number.isFinite(n) ? n : String(v);
  }
  if (col.dataType === "date") {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? String(v) : format(d, "dd/MM/yyyy");
  }
  if (Array.isArray(v)) return v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return String(o.name ?? o.label ?? o.code ?? JSON.stringify(o));
  }
  return String(v);
}

export default function ListExportButton({ endpoint, extraBody, title, moduleKey, getParams, getColumns }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (kind: "xlsx" | "csv") => {
    setOpen(false);
    setBusy(true);
    try {
      const params = getParams() ?? {};
      const [res, configs] = await Promise.all([
        fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...params, ...(extraBody ?? {}) }),
        }),
        getColumns().catch(() => [] as ColumnConfig[]),
      ]);
      const body = (await res.json().catch(() => ({}))) as { data?: Row[]; total?: number; truncated?: boolean; error?: string };
      if (!res.ok) throw new Error(body.error || "The list could not be exported.");
      const rows = body.data ?? [];
      if (!rows.length) {
        toast.info("There is nothing to export for the current filters.");
        return;
      }

      let columns = (Array.isArray(configs) ? configs : [])
        .filter((c) => c.isVisible && !SKIP.has(c.columnKey))
        .sort((a, b) => a.columnOrder - b.columnOrder);
      if (!columns.length) {
        columns = ["name", "email", "phone", "status"].map((key, i) => ({
          columnKey: key,
          label: key[0].toUpperCase() + key.slice(1),
          dataType: "text" as const,
          isVisible: true,
          isPinned: false,
          columnOrder: i,
          columnWidth: 150,
        }));
      }

      const aoa: (string | number)[][] = [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => cellValue(r, c)))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = columns.map((c) => ({ wch: Math.max(12, Math.round((c.columnWidth || 120) / 8), c.label.length + 2) }));
      const fileBase = `${title.replace(/[^\w]+/g, "_")}_${format(new Date(), "yyyyMMdd")}`;

      if (kind === "xlsx") {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 30) || moduleKey.slice(0, 30));
        XLSX.writeFile(wb, `${fileBase}.xlsx`);
      } else {
        const csv = XLSX.utils.sheet_to_csv(ws);
        const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${fileBase}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }

      toast.success(
        body.truncated
          ? `Exported the first ${rows.length.toLocaleString("en-GB")} of ${Number(body.total).toLocaleString("en-GB")} rows. Narrow the filters to export the rest.`
          : `Exported ${rows.length.toLocaleString("en-GB")} ${rows.length === 1 ? "row" : "rows"}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The list could not be exported.");
    } finally {
      setBusy(false);
    }
  };

  const item =
    "flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        title={`Export the ${title.toLowerCase()} list`}
      >
        <Icon icon={busy ? "svg-spinners:180-ring-with-bg" : "tabler:download"} className="h-4.5 w-4.5 text-emerald-700" />
        Export
        <Icon icon="tabler:chevron-down" className="h-4 w-4" />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            <button type="button" className={item} onClick={() => void run("xlsx")}>
              <Icon icon="tabler:file-spreadsheet" className="h-4.5 w-4.5 text-emerald-600" />
              Excel (.xlsx)
            </button>
            <button type="button" className={item} onClick={() => void run("csv")}>
              <Icon icon="tabler:file-type-csv" className="h-4.5 w-4.5 text-emerald-600" />
              CSV (.csv)
            </button>
          </div>
        </>
      )}
    </div>
  );
}
