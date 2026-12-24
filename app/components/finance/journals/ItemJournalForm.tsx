// app/components/finance/journals/ItemJournalForm.tsx
//
// Item Journal, laid out like the General Journal: details (date, reference, balancing G/L
// account), journal lines, and a side column with the summary, attachments and notes.
// Amounts are in the company base currency.

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { DatePicker } from "@/components/ui/date-picker";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { useAttachmentUpload } from "@/app/components/shared/AttachmentPicker";
import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";

import type { ItemJournalFormProps } from "./item-journal/types";
import { useItemJournal } from "./item-journal/hooks/useItemJournal";
import ItemJournalLines from "./item-journal/components/ItemJournalLines";
import ItemJournalModals from "./item-journal/components/ItemJournalModals";

import { PostedTransactionsModal } from "../posted-entries/PostedTransactionsModal";
import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";
import { useFinanceAccess } from "../hooks/useFinanceAccess";
import DeleteDraftJournalButton from "./DeleteDraftJournalButton";

const MODULE = "item_journal";
const ACCEPT = "application/pdf,image/png,image/jpeg";
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 5;

const card = "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
const labelCls = "mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300";
const inputCls =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";

const fmt2 = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = (n: number) => Math.round(n * 100) / 100;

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

/** Button that opens a lookup modal (same as the Bank Account field of the customer/supplier journals). */
function PickerButton({
  text,
  placeholder,
  onClick,
  disabled,
  invalid,
}: {
  text: string;
  placeholder: string;
  onClick: () => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={text || undefined}
      className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm text-slate-900 outline-none transition hover:border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900 ${
        invalid ? "border-rose-400" : "border-slate-200 dark:border-slate-700"
      }`}
    >
      <span className={`truncate ${text ? "" : "text-slate-400"}`}>{text || placeholder}</span>
      {!disabled && <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />}
    </button>
  );
}

export default function ItemJournalForm(props: ItemJournalFormProps) {
  const { slug, journalId, redirectPath } = props;
  // Role permissions (Item Journal): Add / Edit to save, Post to post, Delete for drafts.
  const access = useFinanceAccess("item_journal");
  const readOnly = (props.readOnly ?? false) || !(journalId ? access.canEdit : access.canCreate);
  const router = useRouter();

  const [showNavigateModal, setShowNavigateModal] = useState(false);
  const [showPostConfirmModal, setShowPostConfirmModal] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [accountModal, setAccountModal] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [currencyCode, setCurrencyCode] = useState("GBP");

  /* Attachments: uploaded straight away for a saved journal, otherwise after the first save */
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { upload, isUploading } = useAttachmentUpload();

  const pendingRef = useRef<File[]>([]);
  pendingRef.current = pendingFiles;

  const journal = useItemJournal({ ...props, readOnly }, {
    afterSave: async (id) => {
      const files = pendingRef.current;
      if (!files.length) return;
      try {
        await upload(MODULE, id, files);
        setPendingFiles([]);
      } catch (error) {
        console.error("Item journal attachment upload failed:", error);
        toast.error("The journal was saved, but the attachment could not be uploaded. Please add it again.");
      }
    },
  });

  const {
    loading,
    isPosted,
    errorMsg,
    metadata,
    lines,
    warehouses,
    locationsByWarehouse,
    formDisabled,
    activeAllocationLine,
    isAllocationModalOpen,
    itemActiveModal,
    existingSequences,
    availableStock,
    setItemActiveModal,
    setIsAllocationModalOpen,
    setActiveAllocationLineId,
    handleMetadataChange,
    handleLineChange,
    addLineRow,
    removeLineRow,
    handleMultipleItemSelect,
    handleOpenAllocation,
    handleSaveAllocations,
    handleSaveOrPost,
    setBalancingAccount,
    setLineWarehouseLocation,
    handleLocationSelect,
    stockByItem,
  } = journal;

  /* Company base currency */
  useEffect(() => {
    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: unknown) => {
        const list = Array.isArray(rows) ? (rows as { code?: string; is_base?: boolean }[]) : [];
        const base = list.find((c) => c.is_base);
        if (base?.code) setCurrencyCode(base.code);
      })
      .catch(() => undefined);
  }, []);

  const money = useMemo(() => {
    try {
      const f = new Intl.NumberFormat("en-GB", { style: "currency", currency: currencyCode });
      return (n: number) => f.format(n || 0);
    } catch {
      return (n: number) => `${currencyCode} ${fmt2(n || 0)}`;
    }
  }, [currencyCode]);

  const totals = useMemo(() => {
    let qtyIn = 0;
    let qtyOut = 0;
    let valueIn = 0;
    let valueOut = 0;
    let allocated = 0;
    let withItem = 0;
    for (const line of lines) {
      const qty = Number(line.quantity) || 0;
      const value = round2(qty * (Number(line.cost_per_unit) || 0));
      if (line.transaction_type === "Positive Entry") {
        qtyIn += qty;
        valueIn += value;
      } else {
        qtyOut += qty;
        valueOut += value;
      }
      if (line.item_id) {
        withItem += 1;
        if (line.stock_status === "allocated") allocated += 1;
      }
    }
    return {
      qtyIn,
      qtyOut,
      valueIn: round2(valueIn),
      valueOut: round2(valueOut),
      total: round2(valueIn + valueOut),
      net: round2(valueIn - valueOut),
      allocated,
      withItem,
    };
  }, [lines]);

  const accountMissing = submitted && !metadata.balancing_account_id;
  const busy = loading || isPosting || isUploading;
  const pageLabel = metadata.entry_no || (journalId ? "Journal" : "New Journal");

  const addFiles = async (picked: FileList | null) => {
    setFileProblem(null);
    const list = Array.from(picked ?? []);
    if (fileInput.current) fileInput.current.value = "";
    if (!list.length) return;

    const ok = list.filter((f) => ACCEPT.split(",").includes(f.type) && f.size <= MAX_BYTES);
    if (ok.length < list.length) setFileProblem("Only PDF, JPG or PNG files up to 8 MB can be added.");
    if (!ok.length) return;

    if (journalId) {
      // Saved journal: upload straight away
      try {
        await upload(MODULE, journalId, ok.slice(0, MAX_FILES));
        toast.success(ok.length === 1 ? "File attached." : `${ok.length} files attached.`);
      } catch {
        toast.error("The file could not be uploaded. Please try again.");
      }
      return;
    }

    setPendingFiles((prev) => {
      const next = [...prev, ...ok].slice(0, MAX_FILES);
      if (prev.length + ok.length > MAX_FILES) setFileProblem(`You can add up to ${MAX_FILES} files.`);
      return next;
    });
  };

  const save = () => {
    setSubmitted(true);
    void handleSaveOrPost(false);
  };

  const askPost = () => {
    setSubmitted(true);
    if (!metadata.balancing_account_id) {
      toast.error("Balancing G/L account is required.");
      return;
    }
    setShowPostConfirmModal(true);
  };

  const postJournal = async () => {
    if (isPosting) return;
    setIsPosting(true);
    try {
      const success = await handleSaveOrPost(true);
      if (success) setShowPostConfirmModal(false);
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-5 pb-6">
        <Breadcrumbs items={[{ label: "Item Journals", href: redirectPath }, { label: pageLabel }]} />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
              <Icon icon="tabler:packages" className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">Item Journal</h1>
                {journalId && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                      isPosted
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                        : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isPosted ? "bg-emerald-500" : "bg-amber-500"}`} />
                    {isPosted ? "Posted" : "Draft"}
                    {metadata.entry_no ? ` · ${metadata.entry_no}` : ""}
                  </span>
                )}
              </div>
              <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80">
                Adjust stock quantities and values, posted against a balancing G/L account.
              </p>
            </div>
          </div>
          {isPosted && journalId && (
            <button
              type="button"
              onClick={() => setShowNavigateModal(true)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-900 dark:bg-slate-900 dark:text-emerald-300"
            >
              <Icon icon="tabler:route" className="h-4.5 w-4.5" />
              Navigate
            </button>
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
            <section className={`${card} grid gap-4 p-5 md:grid-cols-3`}>
              <div>
                <label className={labelCls}>
                  Journal Date <span className="text-rose-500">*</span>
                </label>
                <DatePicker
                  value={parseYmd(metadata.entry_date)}
                  onChange={(date) => handleMetadataChange("entry_date", date ? ymdLocal(date) : "")}
                  disabled={formDisabled}
                  className={`${inputCls} ${submitted && !metadata.entry_date ? "border-rose-400" : ""}`}
                />
              </div>
              <div>
                <label htmlFor="ij-reference" className={labelCls}>
                  Reference
                </label>
                <input
                  id="ij-reference"
                  value={metadata.reference ?? ""}
                  onChange={(e) => handleMetadataChange("reference", e.target.value)}
                  disabled={formDisabled}
                  placeholder={metadata.entry_no || "Journal number, given on save"}
                  maxLength={100}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>
                  Balancing G/L Account <span className="text-rose-500">*</span>
                </label>
                <PickerButton
                  text={metadata.balancing_display_name || ""}
                  placeholder="Select G/L account"
                  onClick={() => setAccountModal(true)}
                  disabled={formDisabled}
                  invalid={accountMissing}
                />
                {accountMissing && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Choose the balancing G/L account.</p>
                )}
              </div>
            </section>

            {/* Lines */}
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex items-center gap-3">
                  <SectionIcon icon="tabler:layout-grid" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Journal Lines</h2>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                      Add (+) puts stock in, Less (−) takes it out. Amounts in {currencyCode}.
                    </p>
                  </div>
                </div>
                {!formDisabled && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={addLineRow}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
                    >
                      <Icon icon="tabler:plus" className="h-4 w-4" />
                      Add Line
                    </button>
                    <button
                      type="button"
                      disabled
                      title="Coming next: import lines from a file"
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Icon icon="tabler:upload" className="h-4 w-4" />
                      Import
                    </button>
                  </div>
                )}
              </div>

              <ItemJournalLines
                lines={lines}
                warehouses={warehouses}
                locationsByWarehouse={locationsByWarehouse}
                stockByItem={stockByItem}
                formDisabled={formDisabled}
                money={money}
                itemHref={slug ? (id) => `/${slug}/inventory/items/${id}` : undefined}
                onOpenItem={(index) => setItemActiveModal({ index, type: "item", target: "item" })}
                onWarehouseLocation={setLineWarehouseLocation}
                onLocationChange={handleLocationSelect}
                onLineChange={handleLineChange}
                onOpenAllocation={(line) => void handleOpenAllocation(line)}
                onRemove={removeLineRow}
                showProblems={submitted}
              />

              <div className="flex justify-end px-4 pb-4 pt-2">
                <div className="flex items-center gap-6 rounded-xl bg-emerald-50 px-6 py-3.5 text-[15px] dark:bg-emerald-950/30">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Total Lines: <span className="tabular-nums">{lines.length}</span>
                  </span>
                  <span className="h-5 w-px bg-emerald-200 dark:bg-emerald-800" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Net Value:{" "}
                    <span className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {money(totals.total)}
                    </span>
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
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Lines</dt>
                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{lines.length}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Quantity Added</dt>
                  <dd className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +{totals.qtyIn.toLocaleString("en-GB")}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Quantity Removed</dt>
                  <dd className="font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    −{totals.qtyOut.toLocaleString("en-GB")}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Value Added</dt>
                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{money(totals.valueIn)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Value Removed</dt>
                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{money(totals.valueOut)}</dd>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <dt className="font-semibold text-slate-800 dark:text-slate-200">Stock Value Change</dt>
                  <dd
                    className={`font-bold tabular-nums ${
                      totals.net < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"
                    }`}
                  >
                    {totals.net < 0 ? "−" : totals.net > 0 ? "+" : ""}
                    {money(Math.abs(totals.net))}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Allocation</dt>
                  <dd>
                    {totals.withItem > 0 && totals.allocated === totals.withItem ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Icon icon="tabler:check" className="h-4 w-4" />
                        All allocated
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                        {totals.allocated} of {totals.withItem} allocated
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-emerald-800/80 dark:text-emerald-300/80">Currency</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">{currencyCode}</dd>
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
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    accept={ACCEPT}
                    className="hidden"
                    onChange={(e) => void addFiles(e.target.files)}
                  />
                </>
              )}
              {fileProblem && <p className="mt-2 text-xs text-rose-600">{fileProblem}</p>}

              {pendingFiles.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {pendingFiles.map((f) => (
                    <li
                      key={`${f.name}-${f.size}`}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700"
                    >
                      <Icon
                        icon={f.type === "application/pdf" ? "tabler:file-type-pdf" : "tabler:photo"}
                        className="h-4 w-4 shrink-0 text-emerald-700"
                      />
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
                  <li className="text-[11px] text-slate-500">Uploaded when you save the journal.</li>
                </ul>
              )}

              {journalId ? (
                <div className="mt-3">
                  <AttachmentLinks module={MODULE} recordId={journalId} title="Attached files" emptyText="No files attached yet." />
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
                value={metadata.notes ?? ""}
                onChange={(e) => handleMetadataChange("notes", e.target.value)}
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
            onClick={() => router.push(redirectPath)}
            disabled={busy}
            className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {formDisabled ? "Back" : "Cancel"}
          </button>
          {journalId && !isPosted && access.canDelete && (
            <DeleteDraftJournalButton
              endpoint={`/api/finance/item-journal/${journalId}`}
              entryNo={metadata.entry_no}
              disabled={busy}
              onDeleted={() => router.push(redirectPath)}
            />
          )}
          {!readOnly && !isPosted && (
            <>
              <button
                type="button"
                onClick={save}
                disabled={busy}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon
                  icon={loading && !isPosting ? "tabler:loader-2" : "tabler:device-floppy"}
                  className={`h-5 w-5 ${loading && !isPosting ? "animate-spin" : ""}`}
                />
                Save Draft
              </button>
              {access.canPost && (
              <button
                type="button"
                onClick={askPost}
                disabled={busy}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-6 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50"
              >
                <Icon
                  icon={isPosting ? "tabler:loader-2" : "tabler:check"}
                  className={`h-5 w-5 ${isPosting ? "animate-spin" : ""}`}
                />
                Post Journal
              </button>
              )}
            </>
          )}
        </div>
      </div>

      <ItemJournalModals
        itemModalOpen={itemActiveModal !== null}
        glModalOpen={false}
        warehouseModalOpen={false}
        allocationModalOpen={isAllocationModalOpen}
        activeAllocationLine={activeAllocationLine}
        lines={lines}
        journalId={props.journalId}
        formDisabled={formDisabled}
        existingSequences={existingSequences}
        availableStock={availableStock}
        onCloseItem={() => setItemActiveModal(null)}
        onItemSelect={(item) => void handleMultipleItemSelect([item])}
        onCloseGL={() => undefined}
        onGLSelect={() => undefined}
        onCloseWarehouse={() => undefined}
        onWarehouseSelect={() => undefined}
        onCloseAllocation={() => {
          setIsAllocationModalOpen(false);
          setActiveAllocationLineId(null);
        }}
        onSaveAllocation={handleSaveAllocations}
      />

      {accountModal && (
        <GLAccountLookupModal
          open={accountModal}
          onClose={() => setAccountModal(false)}
          onSelect={(a: GLAccountLookupRecord) => {
            setBalancingAccount(a);
            setAccountModal(false);
          }}
        />
      )}

      {isPosted && journalId && (
        <PostedTransactionsModal
          isOpen={showNavigateModal}
          onClose={() => setShowNavigateModal(false)}
          documentNo={metadata.entry_no}
          documentTitle="Journal"
          fetchEndpoint={`/api/finance/item-journal/${journalId}/posted-entries`}
        />
      )}

      <GeneralConfirmModal
        isOpen={showPostConfirmModal}
        title="Confirmation"
        message="Are you sure you want to post this Journal?"
        onConfirm={postJournal}
        onCancel={() => {
          if (!isPosting) setShowPostConfirmModal(false);
        }}
        loading={isPosting || loading}
      />
    </div>
  );
}
