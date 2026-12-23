// app/components/shared/modals/PO_StockAllocationModal.tsx
//
// Purchase Order line › Stock Allocation: where the incoming quantity goes (storage location,
// batch / serial, dates). Rows are added one by one or imported from Excel / CSV
// (Location Code, Batch No., Serial No., Quantity, Date Received, Prod. Date, Use By Date),
// checked against the warehouse's locations, the item's tracking and the line quantity
// before they are added. Styled like the Prospects module.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import NumericTextInput from "@/components/ui/NumericTextInput";
import { validateStockAllocations, type ItemTrackingType } from "@/app/components/purchases/purchase-orders/utils/purchaseOrder.stock-validation";
import type { PO_StockAllocationRecord } from "@/types/purchase-order";

type WarehouseLocation = { id: string; title: string; code: string | null };

type Props = {
  open: boolean;
  isReadonly?: boolean;
  onClose: () => void;
  onSave: (allocations: PO_StockAllocationRecord[]) => void;
  targetQuantity: number;
  itemId?: string;
  itemCode: string;
  itemName: string;
  warehouseId?: string;
  warehouseName: string;
  uomName?: string;
  trackingType?: ItemTrackingType;
  initialAllocations?: PO_StockAllocationRecord[];
};

/** A row read from an import file, checked. */
type ImportRow = { row: number; record: PO_StockAllocationRecord; errors: string[] };

const EPS = 0.000001;
const round = (n: number) => Math.round((n + Number.EPSILON) * 1_000_000) / 1_000_000;
const today = () => format(new Date(), "yyyy-MM-dd");

const inputCls =
  "h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

/** "2026-12-23" → "23/12/2026" without time-zone shifts. */
function showDate(value?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}
function parseYmd(value?: string | null): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

/** Date cell → YYYY-MM-DD. Accepts Excel dates/serials, 2026-12-23, 23/12/2026, 23-12-2026, 23.12.2026. */
function cellDate(v: unknown): { value: string; bad: boolean } {
  if (v === null || v === undefined || v === "") return { value: "", bad: false };
  if (v instanceof Date && !Number.isNaN(v.getTime())) return { value: format(v, "yyyy-MM-dd"), bad: false };
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? { value: `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`, bad: false } : { value: "", bad: true };
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return valid(+m[3], +m[2], +m[1]);
  return { value: "", bad: true };

  function valid(y: number, mo: number, d: number) {
    const date = new Date(y, mo - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return { value: "", bad: true };
    return { value: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, bad: false };
  }
}

const HEADERS: Record<string, string[]> = {
  location: ["locationcode", "location", "storagelocation", "locationno"],
  batch: ["batchno", "batch", "batchnumber", "lotno", "lot"],
  serial: ["serialno", "serial", "serialnumber"],
  bin: ["bincode", "bin"],
  quantity: ["quantity", "qty"],
  received: ["datereceived", "received", "receiveddate"],
  prod: ["proddate", "productiondate", "manufacturedate", "mfgdate"],
  expiry: ["usebydate", "useby", "expirydate", "expiry", "bestbefore"],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export default function PO_StockAllocationModal({
  open,
  isReadonly = false,
  onClose,
  onSave,
  targetQuantity,
  itemCode,
  itemName,
  warehouseId,
  warehouseName,
  uomName,
  trackingType = "NONE",
  initialAllocations = [],
}: Props) {
  const [locations, setLocations] = useState<WarehouseLocation[]>([]);
  const [allocations, setAllocations] = useState<PO_StockAllocationRecord[]>(initialAllocations);
  const [errors, setErrors] = useState<string[]>([]);
  const [imported, setImported] = useState<{ fileName: string; rows: ImportRow[] } | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const [entry, setEntry] = useState({
    location_id: "",
    location_name: "",
    date_received: today(),
    prod_date: "",
    expiry_date: "",
    batch_no: "",
    serial_no: "",
    quantity: "",
  });

  const isSerial = trackingType === "SERIAL" || trackingType === "BATCH_SERIAL";
  const needsBatch = trackingType === "BATCH" || trackingType === "BATCH_SERIAL";
  const totalAllocated = round(allocations.reduce((s, a) => s + (Number(a.quantity) || 0), 0));
  const remaining = round(targetQuantity - totalAllocated);
  const defaultQty = isSerial ? Math.min(1, Math.max(0, remaining)) : Math.max(0, remaining);
  const entryQty = entry.quantity === "" ? defaultQty : Number(entry.quantity) || 0;

  useEffect(() => {
    if (!warehouseId) return;
    let alive = true;
    fetch(`/api/lookups/locations?warehouse_id=${warehouseId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { data?: WarehouseLocation[] } | null) => {
        if (!alive || !payload) return;
        const data = payload.data ?? [];
        setLocations(data);
        setEntry((e) => (e.location_id ? e : { ...e, location_id: data[0]?.id ?? "", location_name: data[0]?.title ?? "" }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [warehouseId]);

  const locationLabel = (l: WarehouseLocation) => (l.code ? `${l.code} - ${l.title}` : l.title);

  /* ---------------------------------------------------------------- manual entry */

  const addRow = () => {
    if (!entry.location_id) return setErrors(["Choose the storage location."]);
    if (!(entryQty > 0)) return setErrors(["The quantity must be greater than zero."]);
    if (entryQty > remaining + EPS) return setErrors([`The quantity cannot be more than ${remaining} (left to allocate).`]);
    if (isSerial && Math.abs(entryQty - 1) > EPS) return setErrors(["Each serial number must be exactly one unit."]);

    const record: PO_StockAllocationRecord = {
      location_id: entry.location_id,
      location_name: entry.location_name,
      date_received: entry.date_received,
      prod_date: entry.prod_date,
      expiry_date: entry.expiry_date,
      batch_no: entry.batch_no.trim(),
      bin_code: "",
      serial_no: entry.serial_no.trim(),
      quantity: entryQty,
    };
    const problems = validateStockAllocations([...allocations, record], targetQuantity, trackingType).filter((e) => !e.startsWith("Stock allocation incomplete"));
    if (problems.length) return setErrors(problems);

    const next = [...allocations, record];
    setAllocations(next);
    setErrors([]);
    const left = round(targetQuantity - next.reduce((s, a) => s + a.quantity, 0));
    setEntry((e) => ({ ...e, prod_date: "", expiry_date: "", batch_no: "", serial_no: "", quantity: left > 0 ? String(isSerial ? Math.min(1, left) : left) : "" }));
  };

  const removeRow = (index: number) => setAllocations((a) => a.filter((_, i) => i !== index));

  /* ---------------------------------------------------------------- import */

  const downloadTemplate = () => {
    const first = locations[0];
    const example = Math.max(0, remaining) || targetQuantity;
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Location Code", "Batch No.", "Serial No.", "Quantity", "Date Received", "Prod. Date", "Use By Date"],
      [first ? first.code || first.title : "", needsBatch ? "BATCH-001" : "", isSerial ? "SN-0001" : "", isSerial ? 1 : example, today(), "", ""],
    ]);
    sheet["!cols"] = [18, 16, 16, 10, 14, 14, 14].map((wch) => ({ wch }));
    const list = XLSX.utils.aoa_to_sheet([["Location Code", "Location"], ...locations.map((l) => [l.code ?? "", l.title])]);
    list["!cols"] = [{ wch: 18 }, { wch: 32 }];
    const notes = XLSX.utils.aoa_to_sheet([
      ["Item", `${itemCode} - ${itemName}`],
      ["Warehouse", warehouseName],
      ["Line quantity", targetQuantity],
      [],
      ["Location Code", "Code or name of a location of this warehouse (see Locations). Empty = the location chosen in the pop-up."],
      ["Batch No.", needsBatch ? "Required for this item." : "Optional."],
      ["Serial No.", isSerial ? "Required: one row per serial number, quantity 1." : "Optional."],
      ["Quantity", "More than 0. All rows together cannot be more than the line quantity."],
      ["Dates", "YYYY-MM-DD or DD/MM/YYYY. Prod. Date on or before Date Received; Use By Date on or after Prod. Date."],
    ]);
    notes["!cols"] = [{ wch: 16 }, { wch: 90 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Allocations");
    XLSX.utils.book_append_sheet(wb, list, "Locations");
    XLSX.utils.book_append_sheet(wb, notes, "Instructions");
    XLSX.writeFile(wb, `stock_allocation_${(itemCode || "item").replace(/[^a-z0-9_-]+/gi, "_")}.xlsx`);
  };

  const readFile = async (file: File) => {
    setErrors([]);
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null, blankrows: true, raw: true });
      const headerAt = grid.findIndex((r) => Array.isArray(r) && r.some((c) => c !== null && String(c).trim() !== ""));
      if (headerAt < 0) throw new Error("The file is empty.");
      const headers = (grid[headerAt] as unknown[]).map((h) => norm(String(h ?? "")));
      const col = (field: keyof typeof HEADERS) => headers.findIndex((h) => HEADERS[field].includes(h));
      const c = {
        location: col("location"),
        batch: col("batch"),
        serial: col("serial"),
        bin: col("bin"),
        quantity: col("quantity"),
        received: col("received"),
        prod: col("prod"),
        expiry: col("expiry"),
      };
      if (c.quantity < 0) throw new Error('The first row must have a "Quantity" column (download the template).');

      const rows: ImportRow[] = [];
      for (let i = headerAt + 1; i < grid.length; i++) {
        const cells = (grid[i] ?? []) as unknown[];
        if (!cells.some((v) => v !== null && String(v).trim() !== "")) continue;
        const get = (idx: number) => (idx < 0 ? null : cells[idx]);
        const text = (idx: number) => String(get(idx) ?? "").trim();
        const rowErrors: string[] = [];

        // Location: code or name of this warehouse's location; empty = the one chosen in the pop-up
        const locText = text(c.location);
        const loc = locText
          ? locations.find((l) => (l.code ?? "").toLowerCase() === locText.toLowerCase() || l.title.toLowerCase() === locText.toLowerCase())
          : locations.find((l) => l.id === entry.location_id);
        if (!loc) rowErrors.push(locText ? `Location '${locText}' is not a location of ${warehouseName}.` : "Location Code is required.");

        const qRaw = get(c.quantity);
        const qty = typeof qRaw === "number" ? qRaw : Number(String(qRaw ?? "").replace(/[,\s]/g, ""));
        if (!Number.isFinite(qty) || qty <= 0) rowErrors.push("Quantity must be a number greater than 0.");

        const received = cellDate(get(c.received));
        const prod = cellDate(get(c.prod));
        const expiry = cellDate(get(c.expiry));
        if (received.bad) rowErrors.push("Date Received is not a valid date.");
        if (prod.bad) rowErrors.push("Prod. Date is not a valid date.");
        if (expiry.bad) rowErrors.push("Use By Date is not a valid date.");
        const receivedValue = received.value || today();
        if (prod.value && prod.value > receivedValue) rowErrors.push("Prod. Date is after Date Received.");
        if (prod.value && expiry.value && expiry.value < prod.value) rowErrors.push("Use By Date is before Prod. Date.");

        const batch = text(c.batch);
        const serial = text(c.serial);
        if (needsBatch && !batch) rowErrors.push("Batch No. is required for this item.");
        if (isSerial && !serial) rowErrors.push("Serial No. is required for this item.");
        if (isSerial && Number.isFinite(qty) && Math.abs(qty - 1) > EPS) rowErrors.push("A serial-numbered row must have quantity 1.");

        rows.push({
          row: i + 1,
          errors: rowErrors,
          record: {
            location_id: loc?.id ?? "",
            location_name: loc?.title ?? locText,
            date_received: receivedValue,
            prod_date: prod.value,
            expiry_date: expiry.value,
            batch_no: batch,
            bin_code: text(c.bin),
            serial_no: serial,
            quantity: Number.isFinite(qty) ? round(qty) : 0,
          },
        });
        if (rows.length > 1000) throw new Error("A file can hold up to 1,000 rows.");
      }
      if (!rows.length) throw new Error("The file has a header row but no allocations.");

      // Duplicate serial numbers in the file, or against rows already allocated
      const seen = new Map<string, number>();
      for (const a of allocations) if (a.serial_no) seen.set(a.serial_no.toUpperCase(), 0);
      for (const r of rows) {
        const s = r.record.serial_no.toUpperCase();
        if (!s) continue;
        const prev = seen.get(s);
        if (prev !== undefined && (prev > 0 || !replaceExisting)) r.errors.push(prev > 0 ? `Serial No. ${r.record.serial_no} is also on row ${prev}.` : `Serial No. ${r.record.serial_no} is already allocated.`);
        if (prev === undefined || prev === 0) seen.set(s, r.row);
      }
      setImported({ fileName: file.name, rows });
    } catch (err) {
      setImported(null);
      setErrors([err instanceof Error ? err.message : "The file could not be read."]);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const importSummary = useMemo(() => {
    if (!imported) return null;
    const ok = imported.rows.filter((r) => !r.errors.length);
    const qty = round(ok.reduce((s, r) => s + r.record.quantity, 0));
    const base = replaceExisting ? 0 : totalAllocated;
    const over = round(base + qty - targetQuantity);
    return { ok, bad: imported.rows.length - ok.length, qty, over };
  }, [imported, replaceExisting, totalAllocated, targetQuantity]);

  const applyImport = () => {
    if (!imported || !importSummary) return;
    if (importSummary.bad) return setErrors(["Correct the rows with errors in the file and import it again."]);
    if (importSummary.over > EPS) return setErrors([`The imported quantity is ${importSummary.over} more than the line quantity (${targetQuantity}).`]);
    const next = [...(replaceExisting ? [] : allocations), ...importSummary.ok.map((r) => r.record)];
    const problems = validateStockAllocations(next, targetQuantity, trackingType).filter((e) => !e.startsWith("Stock allocation incomplete"));
    if (problems.length) return setErrors(problems);
    setAllocations(next);
    setImported(null);
    setErrors([]);
  };

  /* ---------------------------------------------------------------- save */

  const save = () => {
    const problems = validateStockAllocations(allocations, targetQuantity, trackingType);
    if (problems.length) return setErrors(problems);
    setErrors([]);
    onSave(allocations);
    onClose();
  };

  if (!open) return null;

  const tile = "rounded-lg border px-3 py-2";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white text-slate-800 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between bg-emerald-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
              <Icon icon="tabler:building-warehouse" className="text-xl" />
            </span>
            <div>
              <h3 className="font-semibold">Stock Allocation</h3>
              <p className="text-xs text-emerald-100/80">
                {itemCode}
                {itemName ? ` · ${itemName}` : ""}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-xl text-white/80 hover:text-white" aria-label="Close">
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {/* Summary */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className={`${tile} border-slate-200 dark:border-slate-800`}>
              <p className="text-xs text-slate-500">Item</p>
              <p className="truncate font-semibold text-slate-900 dark:text-slate-100" title={`${itemCode} - ${itemName}`}>
                {itemCode} {itemName && <span className="font-normal text-slate-500">- {itemName}</span>}
              </p>
            </div>
            <div className={`${tile} border-slate-200 dark:border-slate-800`}>
              <p className="text-xs text-slate-500">Warehouse</p>
              <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{warehouseName || "—"}</p>
              {trackingType !== "NONE" && <p className="text-[11px] font-medium text-emerald-700">{trackingType.replace("_", " + ").toLowerCase()} tracked</p>}
            </div>
            <div className={`${tile} border-slate-200 dark:border-slate-800`}>
              <p className="text-xs text-slate-500">Line Quantity</p>
              <p className="text-lg font-bold tabular-nums">
                {targetQuantity} <span className="text-xs font-normal text-slate-400">{uomName}</span>
              </p>
            </div>
            <div className={`${tile} ${remaining !== 0 ? "border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/20" : "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20"}`}>
              <p className={`text-xs font-medium ${remaining !== 0 ? "text-amber-700" : "text-emerald-700"}`}>Left to Allocate</p>
              <p className={`text-lg font-bold tabular-nums ${remaining < 0 ? "text-rose-600" : remaining !== 0 ? "text-amber-700" : "text-emerald-700"}`}>
                {remaining} <span className="text-xs font-normal text-slate-400">{uomName}</span>
              </p>
            </div>
            <div className={`${tile} border-slate-200 dark:border-slate-800`}>
              <p className="text-xs font-medium text-emerald-700">Allocated</p>
              <p className="text-lg font-bold tabular-nums text-emerald-700">
                {totalAllocated} <span className="text-xs font-normal text-slate-400">{uomName}</span>
              </p>
            </div>
          </div>

          {/* Toolbar */}
          {!isReadonly && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">Add the allocations below, or import them from Excel / CSV.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  <Icon icon="tabler:file-download" className="text-emerald-700" />
                  Template
                </button>
                <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30">
                  <Icon icon="tabler:file-upload" />
                  Import
                </button>
                {allocations.length > 0 && (
                  <button type="button" onClick={() => setAllocations([])} className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50">
                    <Icon icon="tabler:eraser" />
                    Clear All
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void readFile(f);
                  }}
                />
              </div>
            </div>
          )}

          {/* Import review */}
          {imported && importSummary && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/10">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 px-4 py-2.5 dark:border-emerald-900">
                <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <Icon icon="tabler:file-spreadsheet" className="text-base text-emerald-700" />
                  <span className="text-slate-800 dark:text-slate-100">{imported.fileName}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-slate-600 dark:bg-slate-900">{imported.rows.length} rows</span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">{importSummary.ok.length} ready · {importSummary.qty} {uomName}</span>
                  {importSummary.bad > 0 && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">{importSummary.bad} with errors</span>}
                  {importSummary.over > EPS && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{importSummary.over} over the line quantity</span>}
                </p>
                <div className="flex items-center gap-3">
                  {allocations.length > 0 && (
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <input type="checkbox" checked={replaceExisting} onChange={(e) => setReplaceExisting(e.target.checked)} className="h-4 w-4 accent-emerald-700" />
                      Replace the {allocations.length} current row{allocations.length === 1 ? "" : "s"}
                    </label>
                  )}
                  <button type="button" onClick={() => setImported(null)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={applyImport}
                    disabled={importSummary.bad > 0 || importSummary.over > EPS || !importSummary.ok.length}
                    className="rounded-md bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Add {importSummary.ok.length} Row{importSummary.ok.length === 1 ? "" : "s"}
                  </button>
                </div>
              </div>
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-emerald-50 text-left font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-1.5">Row</th>
                      <th className="px-3 py-1.5">Location</th>
                      <th className="px-3 py-1.5">Batch No.</th>
                      <th className="px-3 py-1.5">Serial No.</th>
                      <th className="px-3 py-1.5">Received</th>
                      <th className="px-3 py-1.5">Prod.</th>
                      <th className="px-3 py-1.5">Use By</th>
                      <th className="px-3 py-1.5 text-right">Qty</th>
                      <th className="px-3 py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100/70 dark:divide-slate-800">
                    {imported.rows.map((r) => (
                      <tr key={r.row} className={r.errors.length ? "bg-rose-50/70 dark:bg-rose-950/20" : ""}>
                        <td className="px-3 py-1.5 text-slate-500">{r.row}</td>
                        <td className="px-3 py-1.5">{r.record.location_name || "—"}</td>
                        <td className="px-3 py-1.5 font-mono">{r.record.batch_no || "—"}</td>
                        <td className="px-3 py-1.5 font-mono">{r.record.serial_no || "—"}</td>
                        <td className="px-3 py-1.5">{showDate(r.record.date_received)}</td>
                        <td className="px-3 py-1.5">{showDate(r.record.prod_date)}</td>
                        <td className="px-3 py-1.5">{showDate(r.record.expiry_date)}</td>
                        <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{r.record.quantity}</td>
                        <td className="px-3 py-1.5">
                          {r.errors.length ? <span className="text-rose-700">{r.errors.join(" ")}</span> : <span className="font-semibold text-emerald-700">Ready</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Allocations */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="w-40 px-3 py-2.5">Date Received</th>
                  <th className="w-40 px-3 py-2.5">Prod. Date</th>
                  <th className="w-40 px-3 py-2.5">Use By Date</th>
                  <th className="w-56 px-3 py-2.5">Storage Location</th>
                  <th className="px-3 py-2.5">Batch No.</th>
                  <th className="px-3 py-2.5">Serial No.</th>
                  <th className="w-28 px-3 py-2.5 text-right">Qty{uomName ? ` (${uomName})` : ""}</th>
                  <th className="w-16 px-3 py-2.5 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {allocations.length === 0 && isReadonly && (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      No stock allocated.
                    </td>
                  </tr>
                )}
                {allocations.map((a, i) => (
                  <tr key={`${a.location_id}-${a.batch_no}-${a.serial_no}-${i}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-3 py-2">{showDate(a.date_received)}</td>
                    <td className="px-3 py-2">{showDate(a.prod_date)}</td>
                    <td className="px-3 py-2">{showDate(a.expiry_date)}</td>
                    <td className="px-3 py-2">{a.location_name || "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{a.batch_no || "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{a.serial_no || "—"}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{a.quantity}</td>
                    <td className="px-3 py-2 text-center">
                      {!isReadonly && (
                        <button type="button" onClick={() => removeRow(i)} className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove">
                          <Icon icon="tabler:trash" className="text-base" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}

                {!isReadonly && (
                  <tr className="bg-emerald-50/30 dark:bg-slate-800/20">
                    <td className="p-2">
                      <DatePicker
                        value={parseYmd(entry.date_received)}
                        minDate={parseYmd(entry.prod_date)}
                        onChange={(d) => setEntry({ ...entry, date_received: d ? format(d, "yyyy-MM-dd") : "" })}
                      />
                    </td>
                    <td className="p-2">
                      <DatePicker
                        value={parseYmd(entry.prod_date)}
                        maxDate={parseYmd(entry.date_received)}
                        onChange={(d) => setEntry({ ...entry, prod_date: d ? format(d, "yyyy-MM-dd") : "" })}
                      />
                    </td>
                    <td className="p-2">
                      <DatePicker
                        value={parseYmd(entry.expiry_date)}
                        minDate={parseYmd(entry.prod_date)}
                        onChange={(d) => setEntry({ ...entry, expiry_date: d ? format(d, "yyyy-MM-dd") : "" })}
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={entry.location_id}
                        onChange={(e) => {
                          const l = locations.find((x) => x.id === e.target.value);
                          setEntry({ ...entry, location_id: l?.id ?? "", location_name: l?.title ?? "" });
                        }}
                        className={inputCls}
                      >
                        <option value="">Select location</option>
                        {locations.map((l) => (
                          <option key={l.id} value={l.id}>
                            {locationLabel(l)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input value={entry.batch_no} placeholder={needsBatch ? "Batch No. *" : "Batch No."} onChange={(e) => setEntry({ ...entry, batch_no: e.target.value })} className={`${inputCls} font-mono`} />
                    </td>
                    <td className="p-2">
                      <input value={entry.serial_no} placeholder={isSerial ? "Serial No. *" : "Serial No."} onChange={(e) => setEntry({ ...entry, serial_no: e.target.value })} className={`${inputCls} font-mono`} />
                    </td>
                    <td className="p-2">
                      <NumericTextInput
                        value={remaining <= 0 ? 0 : entry.quantity === "" ? defaultQty : Number(entry.quantity)}
                        allowDecimals={!isSerial}
                        min="0"
                        disabled={remaining <= 0}
                        className={`${inputCls} text-right font-semibold`}
                        onChange={(value) => setEntry((e) => ({ ...e, quantity: String(value) }))}
                        placeholder={defaultQty > 0 ? String(defaultQty) : "0"}
                      />
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={addRow}
                        disabled={!entry.location_id || entryQty <= 0 || remaining <= 0}
                        title="Add row"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-emerald-800 text-white shadow-sm transition hover:bg-emerald-900 disabled:opacity-30"
                      >
                        <Icon icon="tabler:plus" />
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {errors.length > 0 && (
            <div className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">
              {errors.map((e, i) => (
                <p key={i}>{e}</p>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-xs text-slate-500">{remaining === 0 ? "The line quantity is fully allocated." : `Allocate ${remaining} ${uomName ?? ""} more to save.`}</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200">
              {isReadonly ? "Close" : "Cancel"}
            </button>
            {!isReadonly && (
              <button type="button" onClick={save} disabled={Math.abs(remaining) > EPS} className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                Save Allocation
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
