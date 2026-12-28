// app/components/shared/AttachmentLinks.tsx
// Short, read-only list of a record's files (for dialogs and table rows). AttachmentsTab is the full view.

"use client";

import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";

import type { AttachmentRecord } from "@/types/attachment";

export async function loadAttachments(url: string): Promise<AttachmentRecord[]> {
  const res = await fetch(url, { cache: "no-store" });
  const json = (await res.json()) as { data?: AttachmentRecord[]; error?: string };
  if (!res.ok) throw new Error(json.error ?? "Could not load the files");
  return json.data ?? [];
}

export function fileIcon(mime: string | null): string {
  if (mime?.startsWith("image/")) return "tabler:photo";
  if (mime === "application/pdf") return "tabler:file-type-pdf";
  if (mime?.includes("sheet") || mime?.includes("excel")) return "tabler:file-spreadsheet";
  if (mime?.includes("word")) return "tabler:file-type-doc";
  return "tabler:file";
}

export function formatSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type Props = {
  module: string;
  recordId: string;
  title?: string;
  emptyText?: string;
};

/** SWR key for one record's file list; refreshed after uploads so open lists update straight away. */
export const attachmentsKey = (module: string, recordId: string) =>
  `/api/attachments?module=${encodeURIComponent(module)}&record_id=${encodeURIComponent(recordId)}`;

export default function AttachmentLinks({ module, recordId, title = "Attachments", emptyText = "No files attached." }: Props) {
  const { data, error, isLoading } = useSWR<AttachmentRecord[], Error>(
    attachmentsKey(module, recordId),
    loadAttachments,
  );

  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
        <Icon icon="tabler:paperclip" className="text-sm text-emerald-700" />
        {title}
        {data && data.length > 0 && <span className="text-slate-400">· {data.length}</span>}
      </div>

      {isLoading ? (
        <div className="h-9 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : error ? (
        <p className="text-xs text-rose-600">{error.message}</p>
      ) : !data?.length ? (
        <p className="text-xs text-slate-500">{emptyText}</p>
      ) : (
        <ul className="space-y-1.5">
          {data.map((file) => (
            <li key={file.id}>
              <a
                href={file.file_path ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm transition hover:border-emerald-500 hover:bg-emerald-50/50 dark:border-slate-700 dark:hover:bg-emerald-950/30"
              >
                <Icon icon={fileIcon(file.mime_type)} className="shrink-0 text-lg text-emerald-700" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-800 dark:text-slate-200">{file.file_name ?? "File"}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {[formatSize(file.file_size), file.created_by_name, format(parseISO(file.created_at), "d MMM yyyy")]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Icon icon="tabler:external-link" className="shrink-0 text-slate-400 group-hover:text-emerald-700" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
