// app/components/shared/AttachmentPicker.tsx
// Choose files on a form before the record exists; upload them with useAttachmentUpload once it is saved.
// For a record that already exists, use AttachmentsTab, which uploads straight away.

"use client";

import { useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { mutate } from "swr";

import { attachmentsKey } from "@/app/components/shared/AttachmentLinks";
import { useUploadThing } from "@/lib/uploadthing";

const ACCEPT = "image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt";
const MAX_FILES = 5;
const MAX_BYTES = 8 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 60_000;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type Props = {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
  hint?: string;
};

export default function AttachmentPicker({
  files,
  onChange,
  disabled = false,
  hint,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState("");

  const add = (picked: FileList | null) => {
    if (!picked) return;
    setProblem("");

    const next = [...files];
    for (const file of Array.from(picked)) {
      if (file.size > MAX_BYTES) {
        setProblem(`${file.name} is larger than 8 MB.`);
        continue;
      }
      if (next.some((f) => f.name === file.name && f.size === file.size))
        continue;
      if (next.length >= MAX_FILES) {
        setProblem(`You can add up to ${MAX_FILES} files.`);
        break;
      }
      next.push(file);
    }

    onChange(next);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={disabled || files.length >= MAX_FILES}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) add(e.dataTransfer.files);
        }}
        className={`flex w-full items-center gap-3 rounded-lg border border-dashed px-3 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
          dragging
            ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30"
            : "border-slate-300 hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
        }`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50">
          <Icon icon="tabler:cloud-upload" className="text-xl" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
            Add files{" "}
            <span className="font-normal text-slate-500">
              or drop them here
            </span>
          </span>
          <span className="block text-xs text-slate-500">
            {hint ?? "PDF, photos, Word or Excel · up to 5 files, 8 MB each"}
          </span>
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => add(e.target.files)}
      />

      {problem && <p className="text-xs text-rose-600">{problem}</p>}

      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((file) => (
            <li
              key={`${file.name}-${file.size}`}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <Icon
                icon={
                  file.type.startsWith("image/")
                    ? "tabler:photo"
                    : file.type === "application/pdf"
                      ? "tabler:file-type-pdf"
                      : "tabler:file"
                }
                className="shrink-0 text-lg text-emerald-700"
              />
              <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-200">
                {file.name}
              </span>
              <span className="shrink-0 text-xs tabular-nums text-slate-500">
                {formatSize(file.size)}
              </span>
              <button
                type="button"
                aria-label={`Take ${file.name} off`}
                disabled={disabled}
                onClick={() => onChange(files.filter((f) => f !== file))}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <Icon icon="tabler:x" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * UploadThing keeps waiting if its server step fails, so give up after a while instead of
 * hanging the form. A plain helper (no hooks): pass it the promise from `startUpload(...)`.
 * Used by useAttachmentUpload, the expense claim form and the portal document upload.
 */
export async function withUploadTimeout<T>(upload: Promise<T>, ms: number = UPLOAD_TIMEOUT_MS): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("The upload took too long")), ms);
  });
  try {
    return await Promise.race([upload, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

/** Uploads files chosen with AttachmentPicker against a saved record. */
export function useAttachmentUpload() {
  const { startUpload, isUploading } = useUploadThing("attachmentUploader");

  const upload = async (
    module: string,
    recordId: string,
    files: File[],
    folder = "General",
  ): Promise<void> => {
    if (!files.length) return;

    const result = await withUploadTimeout(startUpload(files, { module, recordId, folder }));
    if (!result) throw new Error("The files could not be uploaded");

    // Any file list already shown for this record picks up the new files.
    await mutate(attachmentsKey(module, recordId));
  };

  return { upload, isUploading };
}

// /** UploadThing keeps waiting if its server step fails, so give up after a while instead of hanging the form. */
// export async function withUploadTimeout<T>(upload: Promise<T>): Promise<T> {

//   const { startUpload, isUploading } = useUploadThing("attachmentUploader");
//   let timer: number | undefined;
//   const timeout = new Promise<never>((_, reject) => {
//     timer = window.setTimeout(
//       () => reject(new Error("The upload took too long")),
//       UPLOAD_TIMEOUT_MS,
//     );
//   });

//   // try {
//   //   const result = await Promise.race([
//   //     startUpload(files, { module, recordId, folder }),
//   //     timeout,
//   //   ]);
//   //   if (!result) throw new Error("The files could not be uploaded");
//   // } finally {
//   //   window.clearTimeout(timer);
//   // }

//   try {
//     return await Promise.race([upload, timeout]);
//   } finally {
//     window.clearTimeout(timer);
//   }
// }

// // /** Uploads files chosen with AttachmentPicker against a saved record. */
// export function useAttachmentUpload() {
//   const { startUpload, isUploading } = useUploadThing("attachmentUploader");

//   const upload = async (
//     module: string,
//     recordId: string,
//     files: File[],
//     folder = "General",
//   ): Promise<void> => {
//     if (!files.length) return;

//     const result = await withUploadTimeout(
//       startUpload(files, { module, recordId, folder }),
//     );
//     if (!result) throw new Error("The files could not be uploaded");

//     // Any file list already shown for this record picks up the new files.
//     await mutate(attachmentsKey(module, recordId));
//   };

//   return { upload, isUploading };
// }
