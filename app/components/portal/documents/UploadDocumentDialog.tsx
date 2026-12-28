// app/components/portal/documents/UploadDocumentDialog.tsx
// Add a document to my own record: what it is, when it runs out, and the files. HR sees it as well.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { DateField, SelectField } from "@/app/components/hr/employees/profile/profileUi";
import { primaryButtonClass, secondaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import AttachmentPicker, { withUploadTimeout } from "@/app/components/shared/AttachmentPicker";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useUploadThing } from "@/lib/uploadthing";
import { DOCUMENT_CATEGORIES, type DocumentCategory } from "@/types/hr/employee-document";

const CATEGORY_OPTIONS = DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: c }));

export default function UploadDocumentDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [category, setCategory] = useState<DocumentCategory | "">("");
  const [expiry, setExpiry] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { startUpload } = useUploadThing("myDocument", { onUploadError: (err) => setError(err.message) });

  const save = async () => {
    if (!category) return setError("Choose a category.");
    if (files.length === 0) return setError("Add at least one file.");

    setError("");
    setSaving(true);
    try {
      const result = await withUploadTimeout(startUpload(files, { category, expiry_date: expiry || null }));
      // A refused upload has already shown its reason.
      if (!result) return;
      toast.success(files.length === 1 ? "Document added" : `${files.length} documents added`);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The files could not be uploaded");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:cloud-upload" className="text-2xl text-emerald-700" />
          Upload Document
        </DialogTitle>
        <DialogDescription className="text-sm text-slate-500">It is added to your record, where HR can see it too.</DialogDescription>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              id="doc-category"
              label="Category"
              required
              value={category}
              onChange={(v) => setCategory(DOCUMENT_CATEGORIES.find((c) => c === v) ?? "")}
              options={CATEGORY_OPTIONS}
              readonly={saving}
            />
            <DateField id="doc-expiry" label="Expiry date (if it has one)" value={expiry} onChange={setExpiry} readonly={saving} />
          </div>
          <AttachmentPicker files={files} onChange={setFiles} disabled={saving} />
          {error && <p className="text-sm font-medium text-rose-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className={primaryButtonClass}>
            <Icon icon={saving ? "tabler:loader-2" : "tabler:upload"} className={saving ? "animate-spin" : ""} />
            {saving ? "Uploading…" : "Upload"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
