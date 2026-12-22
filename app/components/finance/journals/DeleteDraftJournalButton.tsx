// app/components/finance/journals/DeleteDraftJournalButton.tsx
// "Delete" for a draft journal (the API refuses posted journals).

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";

export default function DeleteDraftJournalButton({
  endpoint,
  entryNo,
  disabled,
  onDeleted,
}: {
  /** e.g. /api/finance/general-journal/<id> */
  endpoint: string;
  entryNo?: string;
  disabled?: boolean;
  onDeleted: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    setDeleting(true);
    try {
      const res = await fetch(endpoint, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "The journal could not be deleted.");
      toast.success(entryNo ? `Journal ${entryNo} deleted.` : "Journal deleted.");
      setConfirm(false);
      onDeleted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The journal could not be deleted.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirm(true)}
        disabled={disabled || deleting}
        className="inline-flex h-11 items-center gap-2 rounded-xl border border-rose-200 bg-white px-5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300"
      >
        <Icon icon={deleting ? "tabler:loader-2" : "tabler:trash"} className={`h-5 w-5 ${deleting ? "animate-spin" : ""}`} />
        Delete
      </button>
      <GeneralConfirmModal
        isOpen={confirm}
        title="Delete Journal"
        message={
          <span>
            Delete draft journal {entryNo ? <strong>{entryNo}</strong> : null} and its lines? This can&apos;t be undone.
          </span>
        }
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
        loading={deleting}
      />
    </>
  );
}
