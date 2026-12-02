// app/components/finance/journals/ItemJournalForm.tsx

"use client";

import React, { useState } from "react";
import { Icon } from "@iconify/react";

import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

import type { ItemJournalFormProps } from "./item-journal/types";

import { useItemJournal } from "./item-journal/hooks/useItemJournal";

import ItemJournalTable from "./item-journal/components/ItemJournalTable";
import ItemJournalModals from "./item-journal/components/ItemJournalModals";

import { PostedTransactionsModal } from "../posted-entries/PostedTransactionsModal";
import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";

export default function ItemJournalForm(props: ItemJournalFormProps) {
  const { journalId, redirectPath, readOnly = false } = props;

  const [showNavigateModal, setShowNavigateModal] = useState(false);
  const [showPostConfirmModal, setShowPostConfirmModal] = useState(false);
  const [isPosting, setIsPosting] = useState(false);

  const journal = useItemJournal(props);

  const {
    loading,
    isPosted,
    errorMsg,
    isEditing,

    setIsEditing,

    metadata,
    lines,
    locationsByWarehouse,

    formDisabled,

    activeAllocationLine,

    isAllocationModalOpen,

    itemActiveModal,
    activeModal,

    warehouseIndex,

    existingSequences,
    availableStock,

    setItemActiveModal,
    setActiveModal,
    setWarehouseIndex,
    setLocationIndex,

    setIsAllocationModalOpen,
    setActiveAllocationLineId,

    handleLineChange,
    addLineRow,
    removeLineRow,

    handleMultipleItemSelect,
    handleWarehouseSelect,
    handleLocationSelect,
    handleModalSelection,

    handleOpenAllocation,
    handleSaveAllocations,

    handleSaveOrPost,
  } = journal;

  const handlePostClick = () => {

    if (formDisabled || isPosting || loading) {
      return;
    }
    setShowPostConfirmModal(true);
  };

  const handlePostJournal = async () => {
    if (isPosting || loading || formDisabled) {
      return;
    }

    setIsPosting(true);

    try {
      const success = await handleSaveOrPost(true);

      if (success) {
        // Keep the user on this page.
        // The hook already sets:
        // isPosted = true
        // isEditing = false

        setShowPostConfirmModal(false);
      }
    } finally {
      setIsPosting(false);
    }
  };

  const btnBase =
    "flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const btnPrimary = `${btnBase} bg-emerald-800 text-white hover:bg-emerald-900`;
  const btnOutline = `${btnBase} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

  const totalQty = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const totalAmount = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
            <Icon icon="tabler:packages" className="h-6 w-6" />
          </div>
          <div>
            <Breadcrumbs
              items={[
                { label: "Item Journals", href: redirectPath },
                { label: metadata.entry_no || "New" },
              ]}
            />
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Item Journal
              </h1>
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                #{metadata.entry_no || "DRAFT"}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                  isPosted
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                    : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${isPosted ? "bg-emerald-500" : "bg-amber-500"}`}
                />
                {isPosted ? "Posted" : journalId ? "Draft" : "New"}
              </span>
              {!isPosted && isEditing && journalId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-400">
                  <Icon icon="tabler:pencil" className="h-3.5 w-3.5" />
                  Editing
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Header actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isPosted && (
            <button
              type="button"
              onClick={() => setShowNavigateModal(true)}
              className={btnOutline}
            >
              <Icon icon="tabler:route" className="h-4.5 w-4.5 text-emerald-700 dark:text-emerald-400" />
              Navigate
            </button>
          )}

          {!readOnly && !formDisabled && !isPosted && (
            <button
              type="button"
              onClick={handlePostClick}
              disabled={loading || isPosting}
              className={`${btnBase} border border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}
            >
              <Icon icon="tabler:send" className="h-4.5 w-4.5" />
              {isPosting ? "Posting..." : "Post Journal"}
            </button>
          )}

          {!readOnly &&
            !isPosted &&
            (!isEditing ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className={btnPrimary}
              >
                <Icon icon="tabler:edit" className="h-4.5 w-4.5" />
                Edit
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSaveOrPost(false)}
                disabled={loading}
                className={btnPrimary}
              >
                <Icon icon="tabler:device-floppy" className="h-4.5 w-4.5" />
                {loading ? "Saving..." : "Save"}
              </button>
            ))}

          <button
            type="button"
            onClick={() => window.location.assign(redirectPath)}
            disabled={loading}
            className={btnOutline}
          >
            <Icon icon="tabler:x" className="h-4.5 w-4.5" />
            {isEditing && !isPosted ? "Cancel" : "Close"}
          </button>
        </div>
      </div>

      {/* Error banner */}
      {errorMsg && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <Icon icon="tabler:alert-triangle" className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="flex-1 font-medium">{errorMsg}</span>
        </div>
      )}

      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-white p-4 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:to-[#11161D]">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            <Icon icon="tabler:list-numbers" className="h-4 w-4" />
            Lines
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{lines.length}</p>
        </div>
        <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-sky-50 to-white p-4 dark:border-sky-900/60 dark:from-sky-950/40 dark:to-[#11161D]">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-400">
            <Icon icon="tabler:stack-2" className="h-4 w-4" />
            Total Quantity
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {totalQty.toLocaleString()}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border-emerald-300 bg-gradient-to-br from-emerald-600 to-emerald-800 p-4 text-white lg:col-span-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-100">
            <Icon icon="tabler:coins" className="h-4 w-4" />
            Total Amount
          </div>
          <p className="mt-2 font-mono text-2xl font-bold">
            {totalAmount.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </p>
        </div>
      </div>

      {/* Journal lines */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
              <Icon icon="tabler:table" className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Journal Lines</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formDisabled
                  ? "Click Edit to change the lines."
                  : "Pick an item, warehouse and location, then enter the quantity and price."}
              </p>
            </div>
          </div>
          {!formDisabled && (
            <button type="button" onClick={addLineRow} className={btnPrimary}>
              <Icon icon="tabler:row-insert-bottom" className="h-4.5 w-4.5" />
              Add Line
            </button>
          )}
        </div>

        <div className="p-3">
          <ItemJournalTable
            lines={lines}
            locationsByWarehouse={locationsByWarehouse}
            formDisabled={formDisabled}
            onLineChange={handleLineChange}
            onOpenItem={(index) =>
              setItemActiveModal({
                index,
                type: "item",
                target: "item",
              })
            }
            onOpenWarehouse={(index) => setWarehouseIndex(index)}
            onLocationChange={(index, location) => {
              handleLocationSelect(index, location);
            }}
            onLocationFocus={(index) => setLocationIndex(index)}
            onOpenGL={(index) =>
              setActiveModal({
                index,
                type: "balancing_account",
                target: "gl",
              })
            }
            onOpenAllocation={handleOpenAllocation}
            onRemove={removeLineRow}
          />
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 border-t border-slate-200/90 px-5 py-2.5 text-xs font-medium text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500" />
            Unallocated
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
            Partial
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Allocated
          </span>
        </div>
      </div>

      <ItemJournalModals
        itemModalOpen={itemActiveModal !== null}
        glModalOpen={activeModal !== null}
        warehouseModalOpen={warehouseIndex !== null}
        allocationModalOpen={isAllocationModalOpen}
        activeAllocationLine={activeAllocationLine}
        formDisabled={formDisabled}
        existingSequences={existingSequences}
        availableStock={availableStock}
        onCloseItem={() => setItemActiveModal(null)}
        onItemSelect={(item) => void handleMultipleItemSelect([item])}
        onCloseGL={() => setActiveModal(null)}
        onGLSelect={handleModalSelection}
        onCloseWarehouse={() => setWarehouseIndex(null)}
        onWarehouseSelect={handleWarehouseSelect}
        onCloseAllocation={() => {
          setIsAllocationModalOpen(false);
          setActiveAllocationLineId(null);
        }}
        onSaveAllocation={handleSaveAllocations}
      />

      {isPosted && (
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
        onConfirm={handlePostJournal}
        onCancel={() => {
          if (!isPosting) {
            setShowPostConfirmModal(false);
          }
        }}
        loading={isPosting || loading}
      />
    </div>
  );
}
