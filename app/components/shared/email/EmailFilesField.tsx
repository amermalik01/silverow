// app/components/shared/email/EmailFilesField.tsx
// "Add files" for an email: price lists, terms, photos… Uploaded as soon as they are picked,
// then sent along with the document PDF. Taking a file off here just leaves it out of the email.

"use client";

import { useRef, useState } from "react";
import { Icon } from "@iconify/react";

import { formatFileSize } from "@/lib/email/render";
import { useUploadThing } from "@/lib/uploadthing";
import type { EmailExtraFile, EmailSource, EmailTemplateKey } from "@/types/email";

const ACCEPT = "image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt";
const MAX_FILES = 5;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

type Props = {
  templateKey: EmailTemplateKey;
  source?: EmailSource;
  files: EmailExtraFile[];
  onChange: (files: EmailExtraFile[]) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
};

function fileIcon(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "tabler:file-type-pdf";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return "tabler:photo";
  if (["xls", "xlsx", "csv"].includes(ext)) return "tabler:file-spreadsheet";
  if (["doc", "docx"].includes(ext)) return "tabler:file-type-doc";
  return "tabler:file";
}

export default function EmailFilesField({ templateKey, source = "document", files, onChange, onBusyChange, disabled = false }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<{ name: string; size: number }[]>([]);
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState("");

  const { startUpload } = useUploadThing("emailAttachment", {
    onUploadProgress: (p) => setProgress(p),
  });

  const add = async (picked: FileList | null) => {
    if (!picked?.length || uploading.length) return;
    setProblem("");

    const chosen: File[] = [];
    let total = files.reduce((s, f) => s + f.size, 0);
    for (const file of Array.from(picked)) {
      if (files.length + chosen.length >= MAX_FILES) {
        setProblem(`You can add up to ${MAX_FILES} files.`);
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        setProblem(`${file.name} is bigger than 16 MB.`);
        continue;
      }
      if (total + file.size > MAX_TOTAL_BYTES) {
        setProblem("Files can be up to 25 MB together.");
        continue;
      }
      if (files.some((f) => f.name === file.name && f.size === file.size)) continue;
      total += file.size;
      chosen.push(file);
    }
    if (inputRef.current) inputRef.current.value = "";
    if (!chosen.length) return;

    setUploading(chosen.map((f) => ({ name: f.name, size: f.size })));
    setProgress(0);
    onBusyChange?.(true);
    try {
      const result = await startUpload(chosen, { template_key: templateKey, source });
      if (!result?.length) throw new Error("The files could not be uploaded. Please try again.");
      onChange([
        ...files,
        ...result.map((r) => ({ name: r.serverData.name, url: r.serverData.url, size: r.serverData.size, type: r.serverData.type })),
      ]);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "The files could not be uploaded. Please try again.");
    } finally {
      setUploading([]);
      onBusyChange?.(false);
    }
  };

  const busy = uploading.length > 0;

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={disabled || busy || files.length >= MAX_FILES}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) void add(e.dataTransfer.files);
        }}
        className={`flex w-full items-center gap-3 rounded-lg border border-dashed px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
          dragging
            ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30"
            : "border-slate-300 hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
        }`}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50">
          <Icon icon="tabler:paperclip" className="text-lg" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
            Add files <span className="font-normal text-slate-500">or drop them here</span>
          </span>
          <span className="block text-xs text-slate-500">PDF, photos, Word or Excel · up to 5 files</span>
        </span>
      </button>
      <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void add(e.target.files)} />

      {problem && <p className="text-xs text-rose-600">{problem}</p>}

      {(files.length > 0 || busy) && (
        <ul className="space-y-1.5">
          {files.map((file) => (
            <li
              key={file.url}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <Icon icon={fileIcon(file.name)} className="shrink-0 text-lg text-emerald-700" />
              <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-200">{file.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatFileSize(file.size)}</span>
              <button
                type="button"
                aria-label={`Leave ${file.name} out`}
                title="Leave this file out"
                disabled={disabled}
                onClick={() => onChange(files.filter((f) => f.url !== file.url))}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <Icon icon="tabler:x" />
              </button>
            </li>
          ))}
          {uploading.map((file) => (
            <li
              key={`up-${file.name}-${file.size}`}
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-sm dark:border-emerald-900 dark:bg-emerald-950/30"
            >
              <Icon icon="tabler:loader-2" className="shrink-0 animate-spin text-lg text-emerald-700" />
              <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">{file.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-emerald-700">{progress}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
