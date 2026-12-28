// app/components/portal/documents/MyDocuments.tsx
// Employee Portal → My Documents: files I added to my record and files HR shares with me.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { fetchData, inputClass, primaryButtonClass, selectClass } from "@/app/components/hr/leaves/leaveUi";
import { fileIcon } from "@/app/components/shared/AttachmentLinks";
import { TablePagination } from "@/app/components/shared/TablePagination";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import type { MyDocument } from "@/types/hr/employee-document";

import { PortalCard } from "../PortalCard";
import PortalPage from "../PortalPage";
import { useMyEmployee } from "../useMyEmployee";
import DocumentTable from "./DocumentTable";
import UploadDocumentDialog from "./UploadDocumentDialog";
import {
  NO_FILTERS,
  WINDOW_DAYS,
  documentCategories,
  documentStatus,
  filterDocuments,
  isRecentlyAdded,
  quickDocuments,
  sortDocuments,
  type DocumentFilters,
  type DocumentSort,
} from "./documentStatus";

const PAGE_SIZE = 10;
const RECENT_DOWNLOADS = 4;

const STATUS_CHOICES: { value: DocumentFilters["status"]; label: string }[] = [
  { value: "", label: "All Status" },
  { value: "active", label: "Active (no expiry)" },
  { value: "valid", label: "Valid" },
  { value: "expiring", label: "Expiring soon" },
  { value: "expired", label: "Expired" },
  { value: "recent", label: "Recently added" },
];

const EXPIRY_CHOICES: { value: DocumentFilters["expiry"]; label: string }[] = [
  { value: "", label: "Any Expiry" },
  { value: "dated", label: "Has an expiry date" },
  { value: "undated", label: "No expiry date" },
];

export default function MyDocuments() {
  const { linked } = useMyEmployee();
  const { data, error, mutate } = useSWR<MyDocument[], Error>(
    linked ? "/api/me/documents" : null,
    fetchData<MyDocument[]>,
  );
  const [filters, setFilters] = useState<DocumentFilters>(NO_FILTERS);
  const [sort, setSort] = useState<DocumentSort>({ key: "added", dir: "desc" });
  const [page, setPage] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [allDownloads, setAllDownloads] = useState(false);

  const today = format(new Date(), "yyyy-MM-dd");
  const documents = data ?? [];
  const change = (next: Partial<DocumentFilters>) => {
    setFilters((f) => ({ ...f, ...next }));
    setPage(1);
  };

  const shown = sortDocuments(filterDocuments(documents, filters, today), sort);
  const filtered = Object.values(filters).some(Boolean);
  const quick = quickDocuments(documents);
  const downloads = documents
    .filter((d): d is MyDocument & { downloaded_at: string } => d.downloaded_at !== null)
    .sort((a, b) => b.downloaded_at.localeCompare(a.downloaded_at));

  const download = async (doc: MyDocument) => {
    setDownloadingId(doc.id);
    try {
      const res = await fetch(`/api/me/documents/${doc.id}/file?download=1`);
      if (!res.ok) throw new Error("The document couldn't be downloaded. Try again.");
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = doc.file_name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      void mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The document couldn't be downloaded. Try again.");
    } finally {
      setDownloadingId(null);
    }
  };

  const countOf = (status: "expiring" | "expired") => documents.filter((d) => documentStatus(d, today) === status).length;
  const cards: { label: string; value: number; icon: string; hint: string; status: DocumentFilters["status"] }[] = [
    { label: "Total Documents", value: documents.length, icon: "tabler:file-text", hint: "Show all documents", status: "" },
    {
      label: "Expiring Soon",
      value: countOf("expiring"),
      icon: "tabler:clock",
      hint: `Running out in the next ${WINDOW_DAYS} days`,
      status: "expiring",
    },
    {
      label: "Recently Added",
      value: documents.filter((d) => isRecentlyAdded(d, today)).length,
      icon: "tabler:file-plus",
      hint: `Added in the last ${WINDOW_DAYS} days`,
      status: "recent",
    },
    { label: "Expired", value: countOf("expired"), icon: "tabler:file-alert", hint: "Past their expiry date", status: "expired" },
  ];

  return (
    <PortalPage title="My Documents" icon="tabler:file-text" description="Access your employment and HR documents.">
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {error.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c, i) => (
          <KpiCard
            key={c.label}
            tone={KPI_TONE_ORDER[i]}
            icon={c.icon}
            label={c.label}
            value={data ? String(c.value) : "—"}
            title={c.hint}
            loading={!data && !error}
            onClick={() => {
              setFilters({ ...NO_FILTERS, status: c.status });
              setPage(1);
            }}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <PortalCard
          icon="tabler:folder"
          title="Documents"
          actions={
            <button type="button" onClick={() => setUploading(true)} className={primaryButtonClass}>
              <Icon icon="tabler:upload" />
              Upload Document
            </button>
          }
        >
          {!data ? (
            !error && <div className="h-64 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : documents.length === 0 ? (
            <div className="py-12 text-center">
              <Icon icon="tabler:file-off" className="mx-auto mb-2 text-4xl text-slate-300" />
              <p className="font-medium text-slate-700 dark:text-slate-300">No documents yet</p>
              <p className="mt-0.5 text-sm text-slate-500">Files you upload and files HR shares with you will show here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                {[{ name: "", count: documents.length }, ...documentCategories(documents)].map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    aria-pressed={filters.category === c.name}
                    onClick={() => change({ category: c.name })}
                    className={`h-8 rounded-full border px-3 text-[13px] font-semibold tabular-nums transition ${
                      filters.category === c.name
                        ? "border-emerald-800 bg-emerald-800 text-white dark:border-emerald-600 dark:bg-emerald-600"
                        : "border-slate-200 text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {c.name || "All Documents"} ({c.count})
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_170px_180px]">
                <div className="relative">
                  <Icon icon="tabler:search" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={filters.search}
                    onChange={(e) => change({ search: e.target.value })}
                    placeholder="Search documents..."
                    aria-label="Search documents"
                    className={`${inputClass} pl-9`}
                  />
                </div>
                <select
                  aria-label="Status"
                  value={filters.status}
                  onChange={(e) => change({ status: STATUS_CHOICES.find((s) => s.value === e.target.value)?.value ?? "" })}
                  className={selectClass}
                >
                  {STATUS_CHOICES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Expiry"
                  value={filters.expiry}
                  onChange={(e) => change({ expiry: EXPIRY_CHOICES.find((s) => s.value === e.target.value)?.value ?? "" })}
                  className={selectClass}
                >
                  {EXPIRY_CHOICES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {shown.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  No documents match.{" "}
                  <button type="button" onClick={() => change(NO_FILTERS)} className="font-semibold text-emerald-800 hover:underline dark:text-emerald-300">
                    Clear filters
                  </button>
                </div>
              ) : (
                <>
                  <DocumentTable
                    documents={shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
                    today={today}
                    sort={sort}
                    onSort={setSort}
                    downloadingId={downloadingId}
                    onDownload={(doc) => void download(doc)}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <TablePagination page={page} pageSize={PAGE_SIZE} total={shown.length} noun="documents" onChange={setPage} />
                    {filtered && (
                      <button type="button" onClick={() => change(NO_FILTERS)} className="text-sm font-semibold text-emerald-800 hover:underline dark:text-emerald-300">
                        Clear filters
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </PortalCard>

        {data && (
          <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-1">
            <PortalCard icon="tabler:bolt" title="Quick Access">
              {quick.length === 0 ? (
                <p className="text-sm text-slate-500">Your contract, payslips and policies show here once they are added.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {quick.map(({ label, doc }) => (
                    <li key={label}>
                      <a
                        href={`/api/me/documents/${doc.id}/file`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={doc.file_name}
                        className="flex items-center gap-2.5 py-2.5 text-sm font-medium text-slate-800 hover:text-emerald-800 dark:text-slate-200 dark:hover:text-emerald-300"
                      >
                        <Icon icon="tabler:folder" className="text-lg text-emerald-700 dark:text-emerald-400" />
                        {label}
                        <Icon icon="tabler:chevron-right" className="ml-auto text-slate-400" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </PortalCard>

            <PortalCard
              icon="tabler:download"
              title="Recent Downloads"
              actions={
                downloads.length > RECENT_DOWNLOADS && (
                  <button
                    type="button"
                    onClick={() => setAllDownloads((all) => !all)}
                    className="text-sm font-semibold text-emerald-800 hover:underline dark:text-emerald-300"
                  >
                    {allDownloads ? "Show Less" : "View All"}
                  </button>
                )
              }
            >
              {downloads.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing downloaded yet.</p>
              ) : (
                <ul className="max-h-[420px] space-y-3 overflow-y-auto">
                  {downloads.slice(0, allDownloads ? undefined : RECENT_DOWNLOADS).map((doc) => (
                    <li key={doc.id} className="flex items-center gap-2.5">
                      <Icon
                        icon={fileIcon(doc.mime_type)}
                        className={`shrink-0 text-2xl ${doc.mime_type === "application/pdf" ? "text-red-600" : "text-emerald-700"}`}
                      />
                      <div className="min-w-0">
                        <div title={doc.file_name} className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
                          {doc.file_name}
                        </div>
                        <div className="text-xs text-slate-500">
                          Downloaded {format(parseISO(doc.downloaded_at), "d MMM yyyy, h:mm a")}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </PortalCard>
          </div>
        )}
      </div>

      {uploading && <UploadDocumentDialog onClose={() => setUploading(false)} onSaved={() => void mutate()} />}
    </PortalPage>
  );
}
