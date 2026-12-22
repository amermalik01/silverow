// app/components/inventory/stock-transfer/TransferStockForm.tsx
//
// Stock Transfer, laid out like the General Journal: details (date, warehouses, transit,
// P.O., shipping), transfer lines, and a side column with the summary, attachments and notes.
// Templates save the warehouses and lines to start a new transfer from.

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { DatePicker } from "@/components/ui/date-picker";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { useAttachmentUpload } from "@/app/components/shared/AttachmentPicker";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { PurchaseOrderLookupModal, type PurchaseOrderLookupItem } from "@/app/components/shared/modals/PurchaseOrderLookupModal";

import type { TransferStockFormProps, TransferTemplateData } from "./transfer-stock/types";
import { useTransferStock } from "./transfer-stock/hooks/useTransferStock";
import { getAllocationTotal, getStockStatus } from "./transfer-stock/utils";
import TransferStockLines from "./transfer-stock/components/TransferStockLines";
import TransferStockModals from "./transfer-stock/components/TransferStockModals";
import { SaveTransferTemplateModal, UseTransferTemplateModal } from "./transfer-stock/components/TransferTemplateModals";

const MODULE = "stock_transfer";
const ACCEPT = "application/pdf,image/png,image/jpeg";
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 5;

const TRANSIT_METHODS = [
  { id: "1", label: "Road" },
  { id: "2", label: "Air" },
  { id: "3", label: "Sea" },
  { id: "4", label: "Rail" },
];

const card = "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
const labelCls = "mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300";
const inputBase =
  "h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";
const inputCls = (bad = false) => `${inputBase} ${bad ? "border-rose-400" : "border-slate-200 dark:border-slate-700"}`;

const fmt2 = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymdLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};

function SectionIcon({ icon }: { icon: string }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
      <Icon icon={icon} className="h-5 w-5" />
    </span>
  );
}

/** Shipping cost input that keeps what is typed ("12." stays "12."). */
function MoneyInput({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled?: boolean }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    if ((Number(text) || 0) !== (value || 0)) setText(value ? String(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      inputMode="decimal"
      value={text}
      disabled={disabled}
      placeholder="0.00"
      onChange={(e) => {
        let raw = e.target.value.replace(/[^0-9.]/g, "");
        const dot = raw.indexOf(".");
        if (dot >= 0) raw = raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, "").slice(0, 2);
        setText(raw);
        onChange(Number(raw) || 0);
      }}
      onBlur={() => text && setText((Number(text) || 0).toFixed(2))}
      className={`${inputCls()} text-right tabular-nums`}
    />
  );
}

export default function TransferStockForm(props: TransferStockFormProps) {
  const { slug, transferStockId, mode = "create" } = props;
  const router = useRouter();
  const listPath = props.redirectPath || (slug ? `/${slug}/inventory/transfer-stock` : "/inventory/transfer-stock");
  const readOnly = mode === "view";

  const [showPostConfirm, setShowPostConfirm] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [useTemplateOpen, setUseTemplateOpen] = useState(false);

  /* Attachments: uploaded straight away for a saved transfer, otherwise after the first save */
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { upload, isUploading } = useAttachmentUpload();
  const pendingRef = useRef<File[]>([]);
  pendingRef.current = pendingFiles;

  const transfer = useTransferStock(props, {
    afterSave: async (id) => {
      // A new transfer gets its own address, so a refresh reopens it
      if (!transferStockId && typeof window !== "undefined" && !window.location.pathname.endsWith(`/${id}`)) {
        window.history.replaceState(null, "", `${listPath}/${id}`);
      }
      const files = pendingRef.current;
      if (!files.length) return;
      try {
        await upload(MODULE, id, files);
        setPendingFiles([]);
      } catch (error) {
        console.error("Stock transfer attachment upload failed:", error);
        toast.error("The transfer was saved, but the attachment could not be uploaded. Please add it again.");
      }
    },
  });

  const {
    loading,
    isPosted,
    errorMsg,
    currentTransferId,
    metadata,
    lines,
    warehouses,
    fromLocations,
    stockFor,
    toLocations,
    formDisabled,
    validationErrors,
    activeAllocationLine,
    itemActiveModal,
    setItemActiveModal,
    isAllocationModalOpen,
    setIsAllocationModalOpen,
    setActiveAllocationLineId,
    handleHeaderChange,
    handleFromWarehouseChange,
    handleToWarehouseChange,
    handleTransitMethodChange,
    handleLineChange,
    handleFromLocationChange,
    handleToLocationChange,
    handleItemSelect,
    addLine,
    removeLine,
    handleOpenAllocation,
    handleSaveAllocations,
    saveDraft,
    postTransfer,
    applyTemplate,
  } = transfer;

  const transferId = currentTransferId || transferStockId || null;
  const warehouseLabel = (id: string) => {
    const w = warehouses.find((x) => x.id === id);
    return w ? [w.code, w.name].filter(Boolean).join(" - ") : "";
  };
  const fromName = warehouses.find((w) => w.id === metadata.warehouse_from_id)?.name || "";
  const metaErr = (k: string) => validationErrors[`metadata.${k}`];

  const totals = useMemo(() => {
    const withItem = lines.filter((l) => l.item_id);
    const qty = withItem.reduce((s, l) => s + (Number(l.qty) || 0), 0);
    const allocatedQty = withItem.reduce((s, l) => s + getAllocationTotal(l.allocations), 0);
    const allocatedLines = withItem.filter((l) => getStockStatus(Number(l.qty) || 0, l.allocations) === "allocated").length;
    return { lines: withItem.length, qty, allocatedQty, allocatedLines };
  }, [lines]);

  const templateData: TransferTemplateData = {
    warehouse_from_id: metadata.warehouse_from_id,
    warehouse_to_id: metadata.warehouse_to_id,
    in_transit_code: metadata.in_transit_code,
    shipping_agent: metadata.shipping_agent,
    notes: metadata.notes,
    lines: lines
      .filter((l) => l.item_id)
      .map((l) => ({
        item_id: l.item_id,
        item_code: l.item_code,
        item_description: l.item_description,
        uom: l.uom,
        qty: Number(l.qty) || 0,
        from_location_id: l.from_location_id,
        from_location_name: l.from_location_name,
        to_location_id: l.to_location_id,
        to_location_name: l.to_location_name,
      })),
  };
  const routeText = [warehouseLabel(metadata.warehouse_from_id), warehouseLabel(metadata.warehouse_to_id)].filter(Boolean).join(" → ");

  const addFiles = async (picked: FileList | null) => {
    setFileProblem(null);
    const list = Array.from(picked ?? []);
    if (fileInput.current) fileInput.current.value = "";
    if (!list.length) return;
    const ok = list.filter((f) => ACCEPT.split(",").includes(f.type) && f.size <= MAX_BYTES);
    if (ok.length < list.length) setFileProblem("Only PDF, JPG or PNG files up to 8 MB can be added.");
    if (!ok.length) return;

    if (transferId) {
      try {
        await upload(MODULE, transferId, ok.slice(0, MAX_FILES));
        toast.success(ok.length === 1 ? "File attached." : `${ok.length} files attached.`);
      } catch {
        toast.error("The file could not be uploaded. Please try again.");
      }
      return;
    }
    setPendingFiles((prev) => {
      if (prev.length + ok.length > MAX_FILES) setFileProblem(`You can add up to ${MAX_FILES} files.`);
      return [...prev, ...ok].slice(0, MAX_FILES);
    });
  };

  const choosePurchaseOrder = (order: PurchaseOrderLookupItem) => {
    handleHeaderChange("po_no", order.order_no);
    handleHeaderChange("shipping_agent", [order.supplier_no, order.supplier_name].filter(Boolean).join(" - "));
    handleHeaderChange("shipping_charge", Number(order.total_amount ?? 0));
    setPoModalOpen(false);
  };

  const confirmPost = async () => {
    if (isPosting) return;
    setIsPosting(true);
    try {
      if (await postTransfer()) setShowPostConfirm(false);
    } finally {
      setIsPosting(false);
    }
  };

  const busy = loading || isPosting || isUploading;
  const pageLabel = metadata.transfer_no || (transferId ? "Transfer" : "New Transfer");

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-5 pb-6">
        <Breadcrumbs items={[{ label: "Stock Transfer", href: listPath }, { label: pageLabel }]} />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
              <Icon icon="tabler:transfer" className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">Stock Transfer</h1>
                {transferId && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                      isPosted
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                        : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isPosted ? "bg-emerald-500" : "bg-amber-500"}`} />
                    {isPosted ? "Posted" : "Draft"}
                    {metadata.transfer_no ? ` · ${metadata.transfer_no}` : ""}
                  </span>
                )}
              </div>
              <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80">Move stock between warehouses and locations.</p>
            </div>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {!formDisabled && (
                <button
                  type="button"
                  onClick={() => setUseTemplateOpen(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Icon icon="tabler:template" className="h-4.5 w-4.5 text-emerald-700" />
                  Use Template
                </button>
              )}
              <button
                type="button"
                onClick={() => setSaveTemplateOpen(true)}
                disabled={!templateData.lines.length}
                title={templateData.lines.length ? undefined : "Add an item first"}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-900 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon icon="tabler:device-floppy" className="h-4.5 w-4.5" />
                Save as Template
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <Icon icon="tabler:alert-triangle" className="mt-0.5 h-5 w-5 shrink-0" />
            <span className="flex-1 font-medium">{errorMsg}</span>
          </div>
        )}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          {/* Main column */}
          <div className="min-w-0 space-y-5">
            {/* Details */}
            <section className={`${card} grid gap-4 p-5 md:grid-cols-2 2xl:grid-cols-4`}>
              <div>
                <label className={labelCls}>
                  Transfer Date <span className="text-rose-500">*</span>
                </label>
                <DatePicker
                  value={parseYmd(metadata.transfer_date)}
                  onChange={(d) => handleHeaderChange("transfer_date", d ? ymdLocal(d) : "")}
                  disabled={formDisabled}
                  className={inputCls(Boolean(metaErr("transfer_date")))}
                />
                {metaErr("transfer_date") && <p className="mt-1 text-[11px] font-medium text-rose-600">{metaErr("transfer_date")}</p>}
              </div>
              <div>
                <label className={labelCls}>
                  From Warehouse <span className="text-rose-500">*</span>
                </label>
                <select
                  value={metadata.warehouse_from_id}
                  disabled={formDisabled}
                  onChange={(e) => void handleFromWarehouseChange(e.target.value)}
                  className={`${inputCls(Boolean(metaErr("warehouse_from_id")))} px-2`}
                >
                  <option value="">Select source warehouse</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {[w.code, w.name].filter(Boolean).join(" - ")}
                    </option>
                  ))}
                </select>
                {metaErr("warehouse_from_id") && <p className="mt-1 text-[11px] font-medium text-rose-600">{metaErr("warehouse_from_id")}</p>}
              </div>
              <div>
                <label className={labelCls}>
                  To Warehouse <span className="text-rose-500">*</span>
                </label>
                <select
                  value={metadata.warehouse_to_id}
                  disabled={formDisabled}
                  onChange={(e) => void handleToWarehouseChange(e.target.value)}
                  className={`${inputCls(Boolean(metaErr("warehouse_to_id")))} px-2`}
                >
                  <option value="">Select destination warehouse</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {[w.code, w.name].filter(Boolean).join(" - ")}
                    </option>
                  ))}
                </select>
                {metaErr("warehouse_to_id") && <p className="mt-1 text-[11px] font-medium text-rose-600">{metaErr("warehouse_to_id")}</p>}
              </div>
              <div>
                <label className={labelCls}>Transit Method</label>
                <select
                  value={metadata.in_transit_code}
                  disabled={formDisabled}
                  onChange={(e) => void handleTransitMethodChange(e.target.value)}
                  className={`${inputCls(Boolean(metaErr("in_transit_code")))} px-2`}
                >
                  <option value="">Direct (no transit)</option>
                  {TRANSIT_METHODS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>P.O. No.</label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={formDisabled}
                    onClick={() => setPoModalOpen(true)}
                    title={metadata.po_no || "Link a purchase order"}
                    className={`flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm outline-none transition hover:border-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-50 dark:bg-slate-950 dark:disabled:bg-slate-900 border-slate-200 dark:border-slate-700`}
                  >
                    <span className={`truncate ${metadata.po_no ? "font-semibold text-emerald-800 dark:text-emerald-400" : "text-slate-400"}`}>
                      {metadata.po_no || "Select purchase order"}
                    </span>
                    {!formDisabled && <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />}
                  </button>
                  {metadata.po_no && !formDisabled && (
                    <button
                      type="button"
                      onClick={() => handleHeaderChange("po_no", "")}
                      aria-label="Clear P.O. No."
                      title="Clear"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 dark:border-slate-700"
                    >
                      <Icon icon="tabler:x" className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label htmlFor="st-agent" className={labelCls}>
                  Shipping Agent
                </label>
                <input
                  id="st-agent"
                  value={metadata.shipping_agent}
                  disabled={formDisabled}
                  onChange={(e) => handleHeaderChange("shipping_agent", e.target.value)}
                  placeholder="Carrier or haulier"
                  maxLength={250}
                  className={inputCls()}
                />
              </div>
              <div>
                <label className={labelCls}>Freight / Shipping Cost</label>
                <MoneyInput value={metadata.shipping_charge} disabled={formDisabled} onChange={(n) => handleHeaderChange("shipping_charge", n)} />
              </div>
              <div className="flex items-end">
                <p className="flex h-10 w-full items-center gap-2 rounded-lg bg-emerald-50 px-3 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <Icon icon="tabler:arrows-right-left" className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span className="truncate">{routeText || "Choose both warehouses"}</span>
                </p>
              </div>
            </section>

            {/* Lines */}
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex items-center gap-3">
                  <SectionIcon icon="tabler:layout-grid" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Transfer Lines</h2>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                      Pick the items, their source and destination locations, and allocate the stock to move.
                    </p>
                  </div>
                </div>
                {!formDisabled && (
                  <button
                    type="button"
                    onClick={addLine}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
                  >
                    <Icon icon="tabler:plus" className="h-4 w-4" />
                    Add Line
                  </button>
                )}
              </div>

              <TransferStockLines
                lines={lines}
                fromLocations={fromLocations}
                toLocations={toLocations}
                formDisabled={formDisabled}
                hasFromWarehouse={Boolean(metadata.warehouse_from_id)}
                hasToWarehouse={Boolean(metadata.warehouse_to_id)}
                validationErrors={validationErrors}
                stockFor={stockFor}
                onLineChange={handleLineChange}
                onOpenItem={(index) => setItemActiveModal({ index, type: "item", target: "item" })}
                onFromLocationChange={handleFromLocationChange}
                onToLocationChange={handleToLocationChange}
                onOpenAllocation={(line) => void handleOpenAllocation(line)}
                onRemove={removeLine}
              />

              <div className="px-2 pb-2">
                <div className="flex flex-wrap items-center justify-end gap-x-8 gap-y-1 rounded-lg bg-emerald-50 px-4 py-3.5 text-[15px] font-bold text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                  <span>
                    Lines: <span className="tabular-nums">{totals.lines}</span>
                  </span>
                  <span>
                    Total Quantity: <span className="tabular-nums text-emerald-700 dark:text-emerald-400">{totals.qty.toLocaleString("en-GB")}</span>
                  </span>
                  <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    Allocated {totals.allocatedQty.toLocaleString("en-GB")} / {totals.qty.toLocaleString("en-GB")}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Side column */}
          <aside className="space-y-5">
            <section className={`${card} p-5`}>
              <div className="mb-4 flex items-center gap-2.5">
                <Icon icon="tabler:file-analytics" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Summary</h2>
              </div>
              <dl className="space-y-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <dt className="shrink-0 text-emerald-800/80 dark:text-emerald-300/80">From</dt>
                  <dd className="text-right font-semibold text-slate-900 dark:text-white">{warehouseLabel(metadata.warehouse_from_id) || "—"}</dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="shrink-0 text-emerald-800/80 dark:text-emerald-300/80">To</dt>
                  <dd className="text-right font-semibold text-slate-900 dark:text-white">{warehouseLabel(metadata.warehouse_to_id) || "—"}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Lines</dt>
                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{totals.lines}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Total Quantity</dt>
                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{totals.qty.toLocaleString("en-GB")}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Shipping Cost</dt>
                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{fmt2(Number(metadata.shipping_charge) || 0)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Allocation</dt>
                  <dd>
                    {totals.lines > 0 && totals.allocatedLines === totals.lines ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Icon icon="tabler:check" className="h-4 w-4" />
                        All allocated
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                        {totals.allocatedLines} of {totals.lines} lines
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
            </section>

            <section className={`${card} p-5`}>
              <div className="mb-3 flex items-center gap-2.5">
                <Icon icon="tabler:paperclip" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Attachment <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                </h2>
              </div>

              {!readOnly && !isPosted && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      void addFiles(e.dataTransfer.files);
                    }}
                    className={`flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center transition disabled:cursor-wait disabled:opacity-60 ${
                      dragging
                        ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30"
                        : "border-slate-300 hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <Icon
                      icon={isUploading ? "tabler:loader-2" : "tabler:upload"}
                      className={`h-6 w-6 text-slate-700 dark:text-slate-300 ${isUploading ? "animate-spin" : ""}`}
                    />
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      {isUploading ? "Uploading..." : "Drop file here or click to upload"}
                    </span>
                    <span className="text-xs text-emerald-700 dark:text-emerald-400">PDF, JPG, PNG (Max 8 MB)</span>
                  </button>
                  <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void addFiles(e.target.files)} />
                </>
              )}
              {fileProblem && <p className="mt-2 text-xs text-rose-600">{fileProblem}</p>}

              {pendingFiles.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {pendingFiles.map((f) => (
                    <li key={`${f.name}-${f.size}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700">
                      <Icon icon={f.type === "application/pdf" ? "tabler:file-type-pdf" : "tabler:photo"} className="h-4 w-4 shrink-0 text-emerald-700" />
                      <span className="min-w-0 flex-1 truncate">{f.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setPendingFiles((prev) => prev.filter((x) => x !== f))}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Icon icon="tabler:x" className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                  <li className="text-[11px] text-slate-500">Uploaded when you save the transfer.</li>
                </ul>
              )}

              {transferId ? (
                <div className="mt-3">
                  <AttachmentLinks module={MODULE} recordId={transferId} title="Attached files" emptyText="No files attached yet." />
                </div>
              ) : (
                (readOnly || isPosted) && <p className="text-sm text-slate-500">No files attached.</p>
              )}
            </section>

            <section className={`${card} p-5`}>
              <div className="mb-3 flex items-center gap-2.5">
                <Icon icon="tabler:notes" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Notes <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                </h2>
              </div>
              <textarea
                value={metadata.notes}
                onChange={(e) => handleHeaderChange("notes", e.target.value)}
                disabled={formDisabled}
                rows={3}
                maxLength={2000}
                placeholder={formDisabled ? "No notes." : "Add a note..."}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
              />
            </section>
          </aside>
        </div>
      </div>

      {/* Footer actions */}
      <div className="sticky bottom-0 z-20 mt-auto rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.15)] backdrop-blur dark:border-slate-800 dark:bg-[#0d1117]/95">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => router.push(listPath)}
            disabled={busy}
            className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {formDisabled ? "Back" : "Cancel"}
          </button>
          {!readOnly && !isPosted && (
            <>
              <button
                type="button"
                onClick={() => void saveDraft()}
                disabled={busy || formDisabled}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon
                  icon={loading && !isPosting ? "tabler:loader-2" : "tabler:device-floppy"}
                  className={`h-5 w-5 ${loading && !isPosting ? "animate-spin" : ""}`}
                />
                Save Draft
              </button>
              <button
                type="button"
                onClick={() => setShowPostConfirm(true)}
                disabled={busy || formDisabled}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-6 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50"
              >
                <Icon icon={isPosting ? "tabler:loader-2" : "tabler:check"} className={`h-5 w-5 ${isPosting ? "animate-spin" : ""}`} />
                Post Transfer
              </button>
            </>
          )}
        </div>
      </div>

      <TransferStockModals
        itemModalOpen={itemActiveModal !== null}
        itemModalState={itemActiveModal}
        allocationModalOpen={isAllocationModalOpen}
        activeAllocationLine={activeAllocationLine}
        formDisabled={formDisabled}
        warehouseFromId={metadata.warehouse_from_id}
        warehouseFromName={fromName}
        transferId={currentTransferId}
        onCloseItem={() => setItemActiveModal(null)}
        onItemSelect={handleItemSelect}
        onCloseAllocation={() => {
          setIsAllocationModalOpen(false);
          setActiveAllocationLineId(null);
        }}
        onSaveAllocation={handleSaveAllocations}
      />

      {poModalOpen && <PurchaseOrderLookupModal isOpen={poModalOpen} onClose={() => setPoModalOpen(false)} onSelectOrder={choosePurchaseOrder} />}

      <SaveTransferTemplateModal
        open={saveTemplateOpen}
        defaultName={routeText ? `Transfer ${routeText}` : ""}
        data={templateData}
        routeText={routeText}
        onClose={() => setSaveTemplateOpen(false)}
      />
      <UseTransferTemplateModal
        open={useTemplateOpen}
        hasLines={templateData.lines.length > 0}
        warehouseName={warehouseLabel}
        onClose={() => setUseTemplateOpen(false)}
        onUse={(t) => {
          void applyTemplate(t.data).then(() => toast.success(`Template "${t.name}" applied.`));
        }}
      />

      <GeneralConfirmModal
        isOpen={showPostConfirm}
        title="Confirmation"
        message="Are you sure you want to post this Stock Transfer?"
        onConfirm={confirmPost}
        onCancel={() => {
          if (!isPosting) setShowPostConfirm(false);
        }}
        loading={isPosting || loading}
      />
    </div>
  );
}
