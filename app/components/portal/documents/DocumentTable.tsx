// app/components/portal/documents/DocumentTable.tsx
// My documents: what each file is, when it runs out, and buttons to open or save it.

"use client";

import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { fileIcon, formatSize } from "@/app/components/shared/AttachmentLinks";
import type { MyDocument } from "@/types/hr/employee-document";

import { DOCUMENT_STATUS, documentStatus, type DocumentSort } from "./documentStatus";

const rowButton =
  "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition disabled:opacity-50";

/** "PDF", "JPG", "DOCX"… */
function fileKind(doc: MyDocument): string {
  if (doc.mime_type === "application/pdf") return "PDF";
  const extension = doc.file_name.includes(".") ? doc.file_name.split(".").pop() : "";
  return extension ? extension.toUpperCase() : "File";
}

const shortDate = (value: string) => format(parseISO(value), "d MMM yyyy");

function SortHeader({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: DocumentSort["key"];
  sort: DocumentSort;
  onSort: (sort: DocumentSort) => void;
}) {
  const active = sort.key === column;
  return (
    <th aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort({ key: column, dir: active && sort.dir === "asc" ? "desc" : "asc" })}
        className="inline-flex items-center gap-1 hover:text-emerald-800 dark:hover:text-emerald-300"
      >
        {label}
        <Icon
          icon={active ? (sort.dir === "asc" ? "tabler:chevron-up" : "tabler:chevron-down") : "tabler:selector"}
          className={active ? "text-emerald-700" : "text-slate-400"}
        />
      </button>
    </th>
  );
}

export default function DocumentTable({
  documents,
  today,
  sort,
  onSort,
  downloadingId,
  onDownload,
}: {
  documents: MyDocument[];
  today: string;
  sort: DocumentSort;
  onSort: (sort: DocumentSort) => void;
  downloadingId: string | null;
  onDownload: (doc: MyDocument) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-[13px] font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-300 [&>th]:whitespace-nowrap [&>th]:px-2.5 [&>th]:py-2.5">
            <SortHeader label="Document" column="name" sort={sort} onSort={onSort} />
            <th>Category</th>
            <SortHeader label="Date Added" column="added" sort={sort} onSort={onSort} />
            <SortHeader label="Expiry Date" column="expiry" sort={sort} onSort={onSort} />
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {documents.map((doc) => {
            const status = DOCUMENT_STATUS[documentStatus(doc, today)];
            const image = doc.mime_type?.startsWith("image/");
            return (
              <tr key={doc.id} className="text-slate-800 dark:text-slate-200 [&>td]:px-2.5 [&>td]:py-2.5">
                <td className="w-full max-w-0">
                  <div className="flex items-center gap-2.5">
                    <Icon
                      icon={fileIcon(doc.mime_type)}
                      className={`shrink-0 text-2xl ${doc.mime_type === "application/pdf" ? "text-red-600" : image ? "text-emerald-700" : "text-sky-700"}`}
                    />
                    <div className="min-w-0">
                      <div title={doc.file_name} className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">
                        {doc.file_name}
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        {[fileKind(doc), formatSize(doc.file_size), doc.mine && "Added by you"].filter(Boolean).join(" • ")}
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-slate-800">
                    <Icon icon="tabler:folder" className="text-sm text-emerald-700 dark:text-emerald-400" />
                    {doc.category}
                  </span>
                </td>
                <td className="whitespace-nowrap tabular-nums">{shortDate(doc.created_at)}</td>
                <td className="whitespace-nowrap tabular-nums">{doc.expiry_date ? shortDate(doc.expiry_date) : "–"}</td>
                <td>
                  <span
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}
                  >
                    <Icon icon={status.icon} />
                    {status.label}
                  </span>
                </td>
                <td>
                  <div className="flex items-center gap-1.5">
                    <a
                      href={`/api/me/documents/${doc.id}/file`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View ${doc.file_name}`}
                      className={`${rowButton} border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800`}
                    >
                      <Icon icon="tabler:eye" className="text-sm" />
                      View
                    </a>
                    <button
                      type="button"
                      disabled={downloadingId !== null}
                      onClick={() => onDownload(doc)}
                      aria-label={`Download ${doc.file_name}`}
                      className={`${rowButton} border-emerald-700 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-950/40`}
                    >
                      <Icon
                        icon={downloadingId === doc.id ? "tabler:loader-2" : "tabler:download"}
                        className={`text-sm ${downloadingId === doc.id ? "animate-spin" : ""}`}
                      />
                      Download
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
