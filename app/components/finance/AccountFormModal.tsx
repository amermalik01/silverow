// app/components/finance/AccountFormModal.tsx
//
// Create / edit a G/L account in a modal (used by the Chart of Accounts list).

"use client";

import { useEffect } from "react";
import { Icon } from "@iconify/react";
import AccountForm from "./AccountForm";

type Props = {
  slug: string;
  /** Account id to edit; omit to create a new account. */
  id?: string;
  /** Shown under the title in edit mode, e.g. "6100 · Office Supplies". */
  subtitle?: string;
  onClose: () => void;
  onSaved: () => void;
};

export default function AccountFormModal({
  slug,
  id,
  subtitle,
  onClose,
  onSaved,
}: Props) {
  const isEdit = !!id;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px] sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-form-modal-title"
        className="flex max-h-[calc(100vh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#11161D]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <Icon
                icon={isEdit ? "tabler:edit" : "tabler:list-tree"}
                className="h-5 w-5 text-[#b8f5cf]"
              />
            </span>
            <div className="min-w-0">
              <h2
                id="account-form-modal-title"
                className="truncate text-base font-bold text-white"
              >
                {isEdit ? "Edit G/L Account" : "New G/L Account"}
              </h2>
              <p className="truncate text-xs text-emerald-100/80">
                {isEdit
                  ? subtitle || "Update the account details"
                  : "Add an account to the chart of accounts"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="rounded-lg p-1.5 text-emerald-100 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>

        <AccountForm
          slug={slug}
          id={id}
          variant="modal"
          onCancel={onClose}
          onSuccess={onSaved}
        />
      </div>
    </div>
  );
}
