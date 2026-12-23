// app/components/migration/MigrationUploadModal.tsx
// Purchase Order › Import Items: the import pop-up (Prospects module style).

"use client";

import { Icon } from "@iconify/react";

import MigrationUploader from "./MigrationUploader";

type Props = {
  open: boolean;
  onClose: () => void;
  purchaseOrder: {
    id?: string;
    order_no?: string;
    supplier_name?: string;
  };
  onCompleted?: () => void;
};

export default function MigrationUploadModal({ open, onClose, purchaseOrder, onCompleted }: Props) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between bg-emerald-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
              <Icon icon="tabler:file-upload" className="text-xl" />
            </span>
            <div>
              <h3 className="font-semibold">Import Purchase Order Lines</h3>
              <p className="text-xs text-emerald-100/80">
                {purchaseOrder.order_no || "New order"}
                {purchaseOrder.supplier_name ? ` · ${purchaseOrder.supplier_name}` : ""}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-xl text-white/80 hover:text-white" aria-label="Close">
            ×
          </button>
        </div>

        <MigrationUploader
          purchaseOrder={purchaseOrder}
          onCancel={onClose}
          onCompleted={() => {
            onCompleted?.();
            onClose();
          }}
        />
      </div>
    </div>
  );
}
