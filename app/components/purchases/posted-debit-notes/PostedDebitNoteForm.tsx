// app/components/purchases/posted-debit-notes/PostedDebitNoteForm.tsx

"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import {
  DebitNote,
  DebitNoteAddress,
  DebitNoteLine,
  DebitNoteMasterData,
} from "@/types/debit-note";
import { useLoader } from "@/app/context/LoaderContext";

import { StockReceiveConfirmModal } from "../../shared/modals/StockReceiveConfirmModal";
import DebitNoteLines from "../debit-notes/DebitNoteLines";
import { OrderFormTabs } from "../debit-notes/OrderFormTabs";
// import { PostedTransactionsModal } from "./PostedTransactionsModal";
import { PostedTransactionsModal } from "../../finance/posted-entries/PostedTransactionsModal";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

interface Props {
  slug: string;
  id?: string;
  isReadOnly?: boolean;
}

type TabType = "general" | "invoicing" | "shipping" | "attachments";

export const PostedDebitNoteForm: React.FC<Props> = ({
  slug,
  id,
  isReadOnly = false,
}) => {
  const router = useRouter();
  const { data: session } = useSession();

  const baseCurrencyCode = session?.user?.base_currency_code || "GBP";
  const [activeTab, setActiveTab] = useState<TabType>("general");
  const [showNavigateModal, setShowNavigateModal] = useState(false);

  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);

  // Manage view/edit state locally
  const [isEditMode, setIsEditMode] = useState<boolean>(!isReadOnly);

  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);

  const [piModalOpen, setPiModalOpen] = useState(false);
  // Add states for modal control
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [isPosting, setIsPosting] = useState(false);

  const { show, hide } = useLoader();

  const noop = () => {};

  const [masterData, setMasterData] = useState<DebitNoteMasterData | null>(
    null,
  );

  const isLoadingStages = !masterData;
  const stages = masterData?.stages ?? [];

  const isUpdateMode = !!id;

  const [note, setNote] = useState<Partial<DebitNote>>({
    debit_note_no: id ? "" : "[Auto-Generated]",
    supplier_id: "",
    supplier_no: "",
    supplier_name: "",
    pay_to_supplier_id: "",
    pay_to_supplier_no: "",
    pay_to_supplier_name: "",
    order_date: new Date().toISOString().split("T")[0],
    expected_date: "",
    invoice_date: new Date().toISOString().split("T")[0],
    receipt_date: new Date().toISOString().split("T")[0],
    due_date: new Date().toISOString().split("T")[0],
    status: "draft",
    reference: "",
    notes: "",
    is_dispatched: false,
    is_posted: false,
  });

  const [primaryAddress, setPrimaryAddress] = useState<
    Partial<DebitNoteAddress>
  >({ address_type: "primary" });

  const [billingAddress, setBillingAddress] = useState<
    Partial<DebitNoteAddress>
  >({
    address_type: "billing",
  });
  const [shippingAddress, setShippingAddress] = useState<
    Partial<DebitNoteAddress>
  >({
    address_type: "shipping",
  });

  const [lines, setLines] = useState<DebitNoteLine[]>([]);

  const isCompleted = note.status === "completed" || note.status === "POSTED";
  const isFormDisabled = !isEditMode || isCompleted;

  // Check if all line items with quantity > 0 have been received
  const isFullyDispatched = useMemo(() => {
    if (lines.length === 0) return false;
    const itemLines = lines.filter((l) => (l.line_type || "ITEM") === "ITEM");
    if (itemLines.length === 0) return false;

    return itemLines.every((l) => {
      const qty = Number(l.quantity || 0);
      const rcvd = Number(l.returned_quantity || 0);
      return qty > 0 && rcvd >= qty;
    });
  }, [lines]);

  const [currencyConfig, setCurrencyConfig] = useState({
    currency_id: "",
    exchange_rate: 1,
  });

  useEffect(() => {
    if (!id) return;
    fetch(`/api/debit-notes/${id}`)
      .then((r) => r.json())
      .then((payload) => {
        if (payload && payload.success && payload.data) {
          const actualData = payload.data;

          console.log("API payload parsed successfully:", actualData);

          setNote(actualData.debitNote || actualData.note || {});
          setLines(actualData.lines || []);

          setPrimaryAddress(
            actualData.primary_address || { address_type: "primary" },
          );
          setBillingAddress(
            actualData.billing_address || { address_type: "billing" },
          );
          setShippingAddress(
            actualData.shipping_address || { address_type: "shipping" },
          );

          setCurrencyConfig({
            currency_id:
              actualData.debitNote?.currency_id ||
              actualData.note?.currency_id ||
              "",
            exchange_rate:
              actualData.debitNote?.exchange_rate ||
              actualData.note?.exchange_rate ||
              1,
          });
        }
      })
      .catch((err) =>
        console.error(
          "Error hydrating historical debit document payload matrix:",
          err,
        ),
      );
  }, [id]);

  const refreshLines = async () => {
    if (!note.id) return;

    const response = await fetch(`/api/debit-notes/${note.id}/lines`);

    const data = await response.json();

    setLines(data.lines ?? []);
  };

  useEffect(() => {
    async function loadMasterData() {
      try {
        const res = await fetch("/api/debit-notes/master-data");
        if (!res.ok) throw new Error();

        const data = await res.json();

        setMasterData(data);
      } catch (err) {
        console.error(err);
      }
    }

    loadMasterData();
  }, []);

  const selectedCurrency = useMemo(() => {
    return (
      masterData?.currencies.find((c) => c.id === currencyConfig.currency_id) ??
      null
    );
  }, [currencyConfig.currency_id, masterData]);

  const financials = useMemo(() => {
    const originalAmount = lines.reduce(
      (sum, l) =>
        sum + Number(Number(l.quantity || 0) * Number(l.unit_cost || 0) || 0),
      0,
    );
    const totalDiscount = lines.reduce(
      (sum, l) => sum + Number(l.discount_amount || 0),
      0,
    );
    const amount = lines.reduce((sum, l) => sum + Number(l.net_amount || 0), 0);
    const vat = lines.reduce((sum, l) => sum + Number(l.vat_amount || 0), 0);
    const amountInclVat = amount + vat;

    const rate =
      Number(currencyConfig.exchange_rate) > 0
        ? Number(currencyConfig.exchange_rate)
        : 1;
    // const amountInclVatLCY = amountInclVat / rate;
    const amountInclVatLCY = Number(amountInclVat) * rate;

    return {
      originalAmount,
      totalDiscount,
      amount,
      vat,
      amountInclVat,
      amountInclVatLCY,
    };
  }, [lines, currencyConfig.exchange_rate]);

  const updateField = <K extends keyof DebitNote>(
    field: K,
    value: DebitNote[K],
  ) => {
    setNote((prev) => ({ ...prev, [field]: value }));
  };

  const inputNotesStyle =
    "w-full min-h-[64px] resize-none rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-800 outline-none disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  const inputStyle =
    "w-full col-span-8 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";
  const inputDateStyle =
    "w-full col-span-8 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  const labelStyle =
    "block col-span-4 truncate text-xs font-medium text-slate-600 dark:text-slate-400";

  const btnBase =
    "flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-semibold shadow-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const btnOutline = `${btnBase} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

  const TAB_META: Record<TabType, { label: string; icon: string }> = {
    general: { label: "General", icon: "tabler:info-circle" },
    invoicing: { label: "Invoicing", icon: "tabler:file-invoice" },
    shipping: { label: "Shipping", icon: "tabler:truck-delivery" },
    attachments: { label: "Attachments", icon: "tabler:paperclip" },
  };

  const docNo = note.debit_note_no;
  const currencyCode = selectedCurrency?.code || baseCurrencyCode;
  const money = (n: number) =>
    n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          {
            label: "Posted Debit Notes",
            href: `/${slug}/purchases/posted-debit-notes`,
          },
          { label: docNo || "" },
        ]}
      />
      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
            <Icon icon="tabler:receipt-refund" className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Posted Debit Note
              </h1>
              {/* {docNo && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                  #{docNo}
                </span>
              )} */}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Posted
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-500/10 dark:bg-slate-800 dark:text-slate-300">
                <Icon icon="tabler:lock" className="h-3.5 w-3.5" />
                Read only
              </span>
            </div>

            {docNo && (
              <span className="text-xs font-semibold text-slate-500">
                {docNo}
              </span>
            )}
          </div>
        </div>

        {/* Header actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isUpdateMode && (
            <button
              type="button"
              onClick={() => setShowNavigateModal(true)}
              className={btnOutline}
            >
              <Icon
                icon="tabler:route"
                className="h-4.5 w-4.5 text-emerald-700 dark:text-emerald-400"
              />
              Navigate
            </button>
          )}
          <button
            type="button"
            onClick={() => router.push(`/${slug}/purchases/posted-debit-notes`)}
            className={btnOutline}
          >
            <Icon icon="tabler:x" className="h-4.5 w-4.5" />
            Close
          </button>
        </div>
      </div>

      {validationErrors.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/40">
          <Icon
            icon="tabler:alert-triangle"
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400"
          />
          <div className="flex-1 space-y-1">
            {validationErrors.map((err, idx) => (
              <p
                key={idx}
                className="text-xs font-medium text-red-700 dark:text-red-300"
              >
                {err}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Header tabs card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        {/* Compact stage tracker (secondary, top right) */}
        {isUpdateMode &&
          !isLoadingStages &&
          stages.length > 0 &&
          (() => {
            const currentStageIndex = stages.findIndex(
              (s) => s.id === note.stage_id,
            );

            return (
              <div className="flex items-center justify-end gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-1 dark:border-slate-800 dark:bg-slate-900/40">
                <span className="hidden shrink-0 items-center gap-1 text-[12px] font-semibold tracking-wider text-slate-400 sm:flex">
                  <Icon
                    icon={
                      isUpdatingStatus ? "tabler:loader-2" : "tabler:route-2"
                    }
                    className={`h-3.5 w-3.5 ${isUpdatingStatus ? "animate-spin" : ""}`}
                  />
                  Stage
                </span>

                <div className="bg-sky-50 text-sky-600 rounded-xl p-1">
                  <ol
                    className={`flex flex-wrap select-none items-center justify-end gap-0.5 text-[11px] font-medium ${
                      isUpdatingStatus ? "pointer-events-none opacity-60" : ""
                    }`}
                  >
                    {stages.map((stage, index) => {
                      const isLast = index === stages.length - 1;
                      const isActive = index === currentStageIndex;
                      const isPassed =
                        currentStageIndex !== -1 && index < currentStageIndex;

                      const chip = isActive
                        ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
                        : isPassed
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-slate-500 dark:text-slate-500";

                      const dot = isActive
                        ? "bg-emerald-600 text-white"
                        : isPassed
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"
                          : "border border-slate-500 text-slate-500 dark:border-slate-600";

                      return (
                        <li
                          key={stage.id}
                          className="flex items-center gap-0.5"
                        >
                          <span
                            title={
                              isActive
                                ? `Current stage: ${stage.name}`
                                : stage.name
                            }
                            aria-current={isActive ? "step" : undefined}
                            className={`flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 ${chip}`}
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold tabular-nums ${dot}`}
                            >
                              {isPassed ? (
                                <Icon
                                  icon="tabler:check"
                                  className="h-2.5 w-2.5"
                                />
                              ) : (
                                index + 1
                              )}
                            </span>
                            <span
                              className={`whitespace-nowrap ${isActive ? "font-semibold" : ""}`}
                            >
                              {stage.name}
                            </span>
                          </span>

                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className={`h-px w-3 ${
                                isPassed
                                  ? "bg-emerald-300 dark:bg-emerald-700"
                                  : "bg-slate-500 dark:bg-slate-700"
                              }`}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            );
          })()}

        {/* Main tabs (primary navigation) */}
        <div className="border-b border-slate-200/90 bg-white px-3 pt-2 dark:border-slate-800 dark:bg-[#11161D]">
          <div className="flex flex-wrap gap-1">
            {(
              ["general", "invoicing", "shipping", "attachments"] as TabType[]
            ).map((tab) => {
              const active = activeTab === tab;
              const meta = TAB_META[tab as keyof typeof TAB_META];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-selected={active}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap rounded-t-xl border-b-[3px] px-3.5 py-2 text-sm transition-colors ${
                    active
                      ? "border-emerald-600 bg-emerald-50/80 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-300"
                      : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-lg transition-colors ${
                      active
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    <Icon icon={meta.icon} className="h-4 w-4" />
                  </span>
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4">
          <OrderFormTabs
            activeTab={activeTab}
            note={note}
            primaryAddress={primaryAddress}
            setPrimaryAddress={noop}
            billingAddress={billingAddress}
            setBillingAddress={noop}
            shippingAddress={shippingAddress}
            setShippingAddress={noop}
            currencyConfig={currencyConfig}
            setCurrencyConfig={noop}
            masterData={masterData}
            updateField={noop}
            onGeneralSupplierSelect={noop}
            onInvoicingSupplierSelect={noop}
            setLocationModalOpen={noop}
            setPiModalOpen={noop}
            onShippingAgentSelect={noop}
            setPurchaserModalOpen={noop}
            labelStyle={labelStyle}
            inputStyle={inputStyle}
            inputDateStyle={inputDateStyle}
            isReadOnly={isFormDisabled}
          />
        </div>
      </div>

      {/* Lines card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="p-4">
          <DebitNoteLines
            lines={lines}
            setLines={setLines}
            isReadonly={isFormDisabled}
            debitNote={note}
            refreshLines={refreshLines}
          />
        </div>

        {/* Notes + totals */}
        <div className="grid grid-cols-1 gap-4 border-t border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/30 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-5">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon
                  icon="tabler:lock"
                  className="h-3.5 w-3.5 text-slate-400"
                />
                Internal Notes
              </label>
              <textarea
                placeholder="No internal notes"
                disabled
                readOnly
                className={`${inputNotesStyle} font-mono`}
                value={note.internal_notes || ""}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon
                  icon="tabler:world"
                  className="h-3.5 w-3.5 text-sky-500"
                />
                External Notes
              </label>
              <textarea
                placeholder="No external notes"
                disabled
                readOnly
                className={`${inputNotesStyle} border-sky-200 bg-sky-50/60 disabled:bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30 dark:disabled:bg-sky-950/30`}
                value={note.notes || ""}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-[#11161D] lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon
                  icon="tabler:arrows-exchange"
                  className="h-4 w-4 text-emerald-600"
                />
                Conversion Rate
              </span>
              <span className="min-w-[110px] rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-end font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                {Number(currencyConfig.exchange_rate || 1).toLocaleString(
                  undefined,
                  {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 6,
                  },
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Incl. VAT (LCY: {baseCurrencyCode})
              </span>
              <span className="min-w-[110px] rounded-md bg-emerald-50 px-2 py-1.5 text-end font-mono text-xs font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                {money(financials.amountInclVatLCY)}
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white font-mono text-xs dark:border-emerald-900 dark:bg-[#11161D] lg:col-span-4">
            <div className="space-y-1.5 p-3">
              {financials.totalDiscount > 0 && (
                <>
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span className="font-sans font-semibold">
                      Original Amount
                    </span>
                    <span>
                      {money(financials.originalAmount)} {currencyCode}
                    </span>
                  </div>
                  <div className="flex justify-between text-amber-600 dark:text-amber-400">
                    <span className="font-sans font-semibold">Discount</span>
                    <span>
                      -{money(financials.totalDiscount)} {currencyCode}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span className="font-sans font-semibold">Amount</span>
                <span>
                  {money(financials.amount)} {currencyCode}
                </span>
              </div>
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span className="font-sans font-semibold">VAT</span>
                <span>
                  {money(financials.vat)} {currencyCode}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between bg-gradient-to-r from-emerald-700 to-emerald-800 px-3 py-2.5 text-white">
              <span className="font-sans text-sm font-semibold">
                Amount Incl. VAT
              </span>
              <span className="text-base font-bold">
                {money(financials.amountInclVat)} {currencyCode}
              </span>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 border-t border-slate-200/90 px-4 py-2.5 text-xs font-medium text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-500" />
            Pending Allocation
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Allocated Stock
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
            Stock Dispatched
          </span>
        </div>
      </div>

      {/* General Ledger Posted Transactions Modal */}
      {id && (
        <PostedTransactionsModal
          isOpen={showNavigateModal}
          onClose={() => setShowNavigateModal(false)}
          documentNo={note.debit_note_no}
          documentTitle="Debit Note"
          fetchEndpoint={`/api/posted-debit-notes/${id}/posted-entries`}
        />
      )}
    </div>
  );
};
{
  /* <PostedTransactionsModal
          isOpen={showNavigateModal}
          onClose={() => setShowNavigateModal(false)}
          debitNoteId={id}
          debitNoteNo={note.debit_note_no}
        /> */
}
