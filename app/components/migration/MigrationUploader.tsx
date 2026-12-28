// app/components/migration/MigrationUploader.tsx
// Purchase Order › Import Items: download the template, upload the file, review every row
// (resolved and checked by the server), then add the lines to the order in one go.

"use client";

import { useMemo, useRef, useState, type DragEvent } from "react";
import { Icon } from "@iconify/react";

import type { MigrationExecuteResponse, MigrationRow } from "@/lib/migration/migration.types";

import MigrationPreview, { type PreviewRow } from "./MigrationPreview";
import MigrationResult from "./MigrationResult";
import Link from "next/link";

type Props = {
  purchaseOrder: { id?: string; order_no?: string; supplier_name?: string };
  onCompleted?: () => void;
  onCancel?: () => void;
};

const money = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function readJson<T>(res: Response): Promise<T & { error?: string }> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || "Something went wrong.");
  return body;
}

export default function MigrationUploader({ purchaseOrder, onCompleted, onCancel }: Props) {
  const purchaseOrderId = purchaseOrder.id ?? "";
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<MigrationRow[]>([]);
  const [checked, setChecked] = useState<PreviewRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState<"" | "upload" | "import">("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [result, setResult] = useState<MigrationExecuteResponse | null>(null);

  const valid = checked.filter((r) => r.success);
  const invalid = checked.filter((r) => !r.success);
  const net = useMemo(() => valid.reduce((s, r) => s + (Number(r.data?.net_amount) || 0), 0), [valid]);
  const gross = useMemo(() => valid.reduce((s, r) => s + (Number(r.data?.gross_amount) || 0), 0), [valid]);
  const shown = errorsOnly ? invalid : checked;
  const canImport = Boolean(purchaseOrderId) && valid.length > 0 && (invalid.length === 0 || skipInvalid) && !busy;

  async function uploadFile(file: File) {
    setBusy("upload");
    setError("");
    setResult(null);
    setFileName(file.name);
    setRows([]);
    setChecked([]);
    setSkipInvalid(false);
    setErrorsOnly(false);
    try {
      const form = new FormData();
      form.append("file", file);
      const uploaded = await readJson<{ rows: MigrationRow[] }>(await fetch("/api/migration/upload", { method: "POST", body: form }));
      const fileRows = uploaded.rows ?? [];
      setRows(fileRows);

      const validated = await readJson<{ rows: PreviewRow[] }>(
        await fetch("/api/migration/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ module: "PURCHASE_ORDER_LINES", purchase_order_id: purchaseOrderId, rows: fileRows }),
        }),
      );
      const byRow = new Map(fileRows.map((r) => [Number(r.__row), r]));
      setChecked((validated.rows ?? []).map((r) => ({ ...r, raw: byRow.get(r.row) as Record<string, unknown> | undefined })));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The file could not be read.");
    } finally {
      setBusy("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function runImport() {
    if (!canImport) return;
    setBusy("import");
    setError("");
    try {
      const data = await readJson<MigrationExecuteResponse>(
        await fetch("/api/migration/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ module: "PURCHASE_ORDER_LINES", purchase_order_id: purchaseOrderId, rows, skip_invalid: skipInvalid }),
        }),
      );
      setResult(data);
      if (data.success > 0) {
        // Let the user see the outcome briefly, then reload the lines
        window.setTimeout(() => onCompleted?.(), 900);
      } else {
        const byRow = new Map(rows.map((r) => [Number(r.__row), r]));
        setChecked(data.rows.map((r) => ({ ...(r as PreviewRow), raw: byRow.get(r.row) as Record<string, unknown> | undefined })));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The import failed.");
    } finally {
      setBusy("");
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void uploadFile(file);
  }

  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm text-slate-700 dark:text-slate-300">
        {!purchaseOrderId && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Save the purchase order before importing lines.</p>}
        {error && <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

        {/* Steps */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_2fr]">
          <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-xs font-semibold tracking-wide text-slate-500">Step 1</p>
            <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">Download the template</p>
            <p className="mt-1 text-xs text-slate-500">
              It lists your warehouses, location codes and VAT rates, and explains each column. Item lines need an Item Code and a Warehouse; G/L lines an account and a unit cost.
            </p>
            <Link
              href="/api/migration/templates"
              className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Icon icon="tabler:file-download" className="text-emerald-700" />
              Download Template
            </Link>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => !busy && fileInputRef.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !busy && fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition ${
              dragging ? "border-emerald-500 bg-emerald-50/60" : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
            }`}
          >
            <Icon icon={busy === "upload" ? "tabler:loader-2" : "tabler:cloud-upload"} className={`text-4xl text-emerald-700 ${busy === "upload" ? "animate-spin" : ""}`} />
            <p className="mt-2 font-semibold text-slate-900 dark:text-slate-100">{busy === "upload" ? "Reading and checking the file..." : "Step 2 · Drop your Excel or CSV file here"}</p>
            <p className="text-xs text-slate-500">or click to choose a file (up to 1,000 lines, 5 MB)</p>
            {fileName && (
              <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <Icon icon="tabler:file-spreadsheet" className="text-emerald-700" />
                {fileName}
              </p>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadFile(file);
              }}
            />
          </div>
        </div>

        {/* Review */}
        {checked.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{checked.length} rows</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{valid.length} ready</span>
                {invalid.length > 0 && <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">{invalid.length} with errors</span>}
                <span className="text-slate-500">
                  Net {money(net)} · Incl. VAT {money(gross)}
                </span>
              </div>
              {invalid.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} className="h-4 w-4 accent-emerald-700" />
                  Show rows with errors only
                </label>
              )}
            </div>
            <MigrationPreview rows={shown} />
          </div>
        )}

        {result && <MigrationResult result={result} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          {invalid.length > 0 && valid.length > 0 ? (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} className="h-4 w-4 accent-emerald-700" />
              Import the {valid.length} valid rows and leave out the {invalid.length} with errors
            </label>
          ) : invalid.length > 0 ? (
            "Correct the rows with errors and upload the file again."
          ) : checked.length ? (
            "Lines are added after the order's existing lines."
          ) : (
            ""
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void runImport()}
            disabled={!canImport}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === "import" && <Icon icon="tabler:loader-2" className="animate-spin" />}
            {busy === "import" ? "Importing..." : `Import ${valid.length || ""} Line${valid.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </>
  );
}
