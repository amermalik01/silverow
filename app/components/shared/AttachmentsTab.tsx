// app/components/shared/AttachmentsTab.tsx

"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import { UploadDropzone } from "@/lib/uploadthing";
import { Icon } from "@iconify/react";
import AttachmentFolderManager from "./AttachmentFolderManager";

export type AttachmentFolder =
  | "Contracts"
  | "Pricing & Rebates"
  | "Finance"
  | "General"
  | string;

export type Attachment = {
  id?: string;
  module: string;
  record_id: string;
  folder?: AttachmentFolder | null;
  file_name?: string;
  file_key?: string;
  file_path?: string;
  mime_type?: string;
  file_size?: number;
  created_at?: string;
  created_by?: string | null;
  created_by_name?: string | null;
};

// type Props = {
//   module: string;
//   recordId: string;
//   readonly?: boolean;
//   onRequestEdit?: () => void;
// };

type Props = {
  module: string;
  recordId: string;
  readonly?: boolean;
  onRequestEdit?: () => void;
  /** Folder cards and the "save to folder" picker. Off for simple lists such as leave proof. */
  showFolders?: boolean;
  /** Folder add / rename / delete. Needs the folder write API for the module. */
  manageFolders?: boolean;
  /** Delete button per file. Off unless the module allows removing files. */
  allowDelete?: boolean;
  /** Heading shown above the files. */
  title?: string;
  /** Text when there are no files yet. */
  emptyText?: string;
  /** Upload box text under the button. */
  uploadHint?: string;
  /** Told when files are added, e.g. so a list can refresh its paperclip count. */
  onChanged?: () => void;
  /** Upload area and file list side by side (parties do this by default). */
  sideBySide?: boolean;
  /**
   * Fits a fixed-height tab panel (order documents do this by default): one-line header with a
   * folder filter, a short upload box and the file list side by side. Only the file list scrolls.
   */
  compact?: boolean;
};

/** Modules whose records are parties (share the "parties" folder set). */
const PARTY_MODULES = ["crm", "srm", "customer", "supplier", "finance"];

/** Order documents: upload area and file listing side by side, like the parties. */
const ORDER_MODULES = [
  "purchase_order",
  "purchase_invoice",
  "purchase_receipt",
  "debit_note",
  "sales_order",
  "sales_quote",
  "sales_invoice",
  "sales_return",
  "credit_note",
];

export type AttachmentFolderOption = {
  id: string;
  name: string;
  sort_order: number;
  /** Files in this folder across all records of the module. */
  file_count: number;
};

/**
 * Folder a file belongs to. Keyword guessing (contracts, pricing, finance)
 * only applies to parties, and only to folders that still exist.
 */
function inferFolderFromFile(
  file: Attachment | undefined,
  folderNames: string[],
  isPartyModule: boolean,
): AttachmentFolder {
  if (file?.folder) return file.folder;

  const fallback = folderNames.includes("General")
    ? "General"
    : (folderNames[0] ?? "General");

  if (!isPartyModule) return fallback;

  const has = (name: string) => folderNames.includes(name);
  const name = (file?.file_name || "").toLowerCase();
  const mime = (file?.mime_type || "").toLowerCase();

  if (
    has("Contracts") &&
    (name.includes("contract") ||
      name.includes("agreement") ||
      name.includes("nda"))
  ) {
    return "Contracts";
  }
  if (
    has("Pricing & Rebates") &&
    (name.includes("price") ||
      name.includes("rebate") ||
      name.includes("quote"))
  ) {
    return "Pricing & Rebates";
  }
  if (
    has("Finance") &&
    (name.includes("invoice") ||
      name.includes("statement") ||
      name.includes("credit") ||
      mime.includes("spreadsheet") ||
      mime.includes("excel"))
  ) {
    return "Finance";
  }
  return fallback;
}

// export default function AttachmentsTab({
//   module,
//   recordId,
//   readonly = false,
//   showFolders = true,
//   onRequestEdit,
// }: Props) {

export default function AttachmentsTab({
  module,
  recordId,
  readonly = false,
  onRequestEdit,
  showFolders = true,
  manageFolders = false,
  allowDelete = false,
  sideBySide: sideBySideProp,
  compact: compactProp,
  title = "Attachments",
  emptyText,
  uploadHint = "Drag & drop files here or click to browse • PDF, Excel, Word, Images (max 10 MB)",
  onChanged,
}: Props) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);

  // Folder selection state
  const [selectedFolder, setSelectedFolder] = useState<string>("General");
  const [activeFolderFilter, setActiveFolderFilter] = useState<string | null>(
    null,
  );

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadComplete, setUploadComplete] = useState(false);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Attachment | null>(null);

  /* Drag a file onto a folder card to move it there */
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveMessage, setMoveMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  /* Folders: per module, configurable at runtime (Manage folders) */
  const isPartyModule = PARTY_MODULES.includes(module.toLowerCase());
  /* Parties, order documents (and modules that ask for it) get the upload area and the listing side by side */
  const isOrderModule = ORDER_MODULES.includes(module.toLowerCase());
  const sideBySide = (sideBySideProp ?? (isPartyModule || isOrderModule)) && !readonly;
  /* Order documents: fits the form's fixed-height tab panel, only the file list scrolls */
  const compact = compactProp ?? isOrderModule;
  const [folders, setFolders] = useState<AttachmentFolderOption[]>([]);
  const [manageOpen, setManageOpen] = useState(false);
  const [maxFolders, setMaxFolders] = useState(8);
  const [maxNameLength, setMaxNameLength] = useState(20);

  const loadFolders = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/attachments/folders?module=${encodeURIComponent(module)}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error("Failed to load folders");
      const data = (await res.json()) as {
        folders?: AttachmentFolderOption[];
        max_folders?: number;
        max_name_length?: number;
      };
      setFolders(data.folders ?? []);
      if (typeof data.max_folders === "number") setMaxFolders(data.max_folders);
      if (typeof data.max_name_length === "number") {
        setMaxNameLength(data.max_name_length);
      }
    } catch (err) {
      console.error(err);
      /* Keep the tab usable even if folders cannot load */
      setFolders((current) =>
        current.length
          ? current
          : [{ id: "general", name: "General", sort_order: 0, file_count: 0 }],
      );
    }
  }, [module]);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  const folderNames = useMemo(() => folders.map((f) => f.name), [folders]);

  /* Configured folders + any folder name still used by this record's files */
  const displayFolders = useMemo(() => {
    const names = [...folderNames];
    for (const file of files) {
      const name = inferFolderFromFile(file, folderNames, isPartyModule);
      if (!names.some((n) => n.toLowerCase() === name.toLowerCase())) {
        names.push(name);
      }
    }
    return names;
  }, [folderNames, files, isPartyModule]);

  /* Keep the upload target valid when folders change */
  useEffect(() => {
    if (!folderNames.length) return;
    if (!folderNames.includes(selectedFolder)) {
      setSelectedFolder(
        folderNames.includes("General") ? "General" : folderNames[0],
      );
    }
    if (
      activeFolderFilter &&
      !displayFolders.some(
        (name) => name.toLowerCase() === activeFolderFilter.toLowerCase(),
      )
    ) {
      setActiveFolderFilter(null);
    }
  }, [folderNames, displayFolders, selectedFolder, activeFolderFilter]);

  const formatDate = (date?: string) => {
    if (!date) return "Not available";
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return "Not available";
    return parsed.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const loadFiles = useCallback(async () => {
    try {
      setLoading(true);

      const params = new URLSearchParams({
        module,
        record_id: recordId,
      });

      const res = await fetch(`/api/attachments?${params.toString()}`);

      if (!res.ok) {
        throw new Error("Failed to load attachments");
      }

      const data = await res.json();
      setFiles(data.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [module, recordId]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const name of displayFolders) counts[name.toLowerCase()] = 0;
    for (const file of files) {
      const key = inferFolderFromFile(file, folderNames, isPartyModule).toLowerCase();
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [files, displayFolders, folderNames, isPartyModule]);

  const visibleFiles = useMemo(() => {
    if (!activeFolderFilter) return files;
    return files.filter(
      (f) =>
        inferFolderFromFile(f, folderNames, isPartyModule).toLowerCase() ===
        activeFolderFilter.toLowerCase(),
    );
  }, [files, activeFolderFilter, folderNames, isPartyModule]);

  /* Files can be moved when folders are shown and the record can be edited */
  const canMoveFiles = showFolders && !readonly && folderNames.length > 1;

  useEffect(() => {
    if (!moveMessage) return;
    const timer = window.setTimeout(() => setMoveMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [moveMessage]);

  const endDrag = () => {
    setDraggingId(null);
    setDropFolder(null);
  };

  const moveFile = async (fileId: string, folderName: string) => {
    const file = files.find((f) => f.id === fileId);
    if (!file) return;
    const from = inferFolderFromFile(file, folderNames, isPartyModule);
    if (from.toLowerCase() === folderName.toLowerCase()) return;

    // Show it in the new folder straight away; put it back if the server refuses
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, folder: folderName } : f)));
    setMovingId(fileId);

    try {
      const params = new URLSearchParams({ module, record_id: recordId });
      const res = await fetch(`/api/attachments/${fileId}?${params.toString()}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder: folderName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Could not move the file.");

      setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, folder: data.folder || folderName } : f)));
      setMoveMessage({ tone: "ok", text: `Moved "${file.file_name}" to ${data.folder || folderName}.` });
      onChanged?.();
    } catch (err) {
      setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, folder: file.folder } : f)));
      setMoveMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not move the file." });
    } finally {
      setMovingId(null);
    }
  };

  const handleDeleteClick = (attachment: Attachment) => {
    setDeleteTarget(attachment);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.id) {
      return;
    }

    const id = deleteTarget.id;

    try {
      setDeletingId(id);

      // const res = await fetch(`/api/attachments/${id}`, {
      //   method: "DELETE",
      // });

      const params = new URLSearchParams({
        module,
        record_id: recordId,
      });

      const res = await fetch(`/api/attachments/${id}?${params.toString()}`, {
        method: "DELETE",
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data?.error || "Failed to delete attachment");
      }

      setFiles((prev) => prev.filter((item) => item.id !== id));
      setDeleteTarget(null);
    } catch (err) {
      console.error("Delete operation failed:", err);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCancelDelete = () => {
    if (deletingId) {
      return;
    }
    setDeleteTarget(null);
  };

  const isPreviewable = (mimeType?: string) => {
    if (!mimeType) return false;
    return mimeType === "application/pdf" || mimeType.startsWith("image/");
  };

  const getFileTypeLabel = (fileName?: string, mimeType?: string) => {
    if (mimeType === "application/pdf") return "PDF";
    if (mimeType?.startsWith("image/")) return "IMAGE";
    if (fileName?.includes(".")) {
      return fileName.split(".").pop()?.toUpperCase() || "DOC";
    }
    return "DOC";
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getFileIconColor = (mimeType?: string) => {
    if (mimeType === "application/pdf") {
      return "text-red-600 bg-red-50 border-red-200/70 dark:bg-red-950/40 dark:text-red-400 dark:border-red-900/60";
    }
    if (mimeType?.startsWith("image/")) {
      return "text-purple-600 bg-purple-50 border-purple-200/70 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-900/60";
    }
    if (mimeType?.includes("spreadsheet") || mimeType?.includes("excel")) {
      return "text-emerald-700 bg-emerald-50 border-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900/60";
    }
    if (mimeType?.includes("word") || mimeType?.includes("document")) {
      return "text-sky-700 bg-sky-50 border-sky-200/70 dark:bg-sky-950/40 dark:text-sky-400 dark:border-sky-900/60";
    }
    return "text-black bg-slate-100 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800";
  };

  /* Few-folder modules: 2 or 4 per row with a little more breathing room */
  const compactFolders = maxFolders <= 4;

  const cardClass =
    "rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#11161D] shadow-2xs transition-colors";

  /* ---------------------------------------------------------------- compact (order documents) */
  const compactView = (
    <div className="flex h-[178px] min-h-0 flex-col gap-2">
      {/* One-line header (178px = the order forms' 210px tab panel less its padding) */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex shrink-0 items-center gap-2">
          <Icon icon="tabler:paperclip" className="shrink-0 text-xl text-emerald-800" />
          <h3 className="text-sm font-semibold text-black dark:text-slate-100">{title}</h3>
          <span className="rounded-full border border-emerald-200/70 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-400">
            {files.length} {files.length === 1 ? "file" : "files"}
          </span>
        </div>
        {/* Folder chips: click to show a folder's files, drop a file on one to move it there */}
        {showFolders && displayFolders.length > 0 && (
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:thin]">
            {displayFolders.map((folderName) => {
              const count = folderCounts[folderName.toLowerCase()] || 0;
              const active = activeFolderFilter === folderName;
              const canDrop = !!draggingId && folderNames.includes(folderName);
              const isDropTarget = canDrop && dropFolder === folderName;
              return (
                <button
                  key={folderName}
                  type="button"
                  onDragOver={(event) => {
                    if (!canDrop) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (dropFolder !== folderName) setDropFolder(folderName);
                  }}
                  onDragLeave={() => {
                    if (dropFolder === folderName) setDropFolder(null);
                  }}
                  onDrop={(event) => {
                    if (!canDrop) return;
                    event.preventDefault();
                    const fileId = event.dataTransfer.getData("application/x-attachment-id") || draggingId;
                    endDrag();
                    if (fileId) void moveFile(fileId, folderName);
                  }}
                  onClick={() => {
                    setSelectedFolder(folderName);
                    setActiveFolderFilter((prev) => (prev === folderName ? null : folderName));
                  }}
                  title={`${folderName} (${count} ${count === 1 ? "file" : "files"})${canMoveFiles ? " – drop a file here to move it" : ""}`}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition ${
                    isDropTarget
                      ? "scale-105 border-emerald-500 bg-emerald-100 text-emerald-800 ring-2 ring-emerald-500"
                      : canDrop
                        ? "border-dashed border-emerald-400 bg-white text-emerald-800 dark:bg-slate-950"
                        : active
                          ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "border-slate-200 bg-white text-slate-700 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                  }`}
                >
                  <Icon icon={isDropTarget ? "tabler:folder-down" : active ? "tabler:folder-open" : "tabler:folder"} className="text-sm text-emerald-700" />
                  <span className="max-w-[110px] truncate">{folderName}</span>
                  <span className="tabular-nums text-[10px] font-medium text-slate-400">{count}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-2">
          {!readonly && showFolders && (
            <button
              type="button"
              onClick={() => setManageOpen(true)}
              title={`Add, rename, re-order or delete folders (max ${maxFolders})`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 px-2 text-xs font-semibold text-slate-700 hover:border-emerald-600 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-300"
            >
              <Icon icon="tabler:folder-cog" className="text-sm" />
              Folders
            </button>
          )}
        </div>
      </div>

      <div className={`grid min-h-0 flex-1 gap-3 ${readonly ? "grid-cols-1" : "grid-cols-1 md:grid-cols-[minmax(240px,2fr)_3fr]"}`}>
        {/* Upload */}
        {!readonly && (
          <div className="flex min-h-0 flex-col justify-between rounded-xl border border-dashed border-emerald-400/80 bg-emerald-50/20 p-2.5 dark:border-emerald-800/80 dark:bg-[#11161D]">
            <UploadDropzone
              endpoint="attachmentUploader"
              input={{ module, recordId, folder: selectedFolder }}
              config={{ mode: "auto" }}
              onUploadBegin={() => {
                setUploading(true);
                setUploadComplete(false);
                onRequestEdit?.();
              }}
              onClientUploadComplete={() => {
                setUploading(false);
                setUploadComplete(true);
                loadFiles();
                onChanged?.();
                window.setTimeout(() => setUploadComplete(false), 2500);
              }}
              onUploadError={(error: Error) => {
                setUploading(false);
                setUploadComplete(false);
                console.error(`Upload error: ${error.message}`);
              }}
              appearance={{
                container: "w-full min-h-0 flex-1 border-0 bg-transparent p-0 m-0 gap-1 flex flex-col items-center justify-center",
                uploadIcon: "h-6 w-6 text-emerald-700",
                label: "text-xs font-bold text-black dark:text-slate-100 cursor-pointer mt-0",
                allowedContent: "text-[10px] text-slate-500 dark:text-slate-400 h-auto",
                button: [
                  "h-7 px-3 rounded-md text-xs font-semibold text-white mt-1",
                  uploading ? "bg-slate-400 cursor-not-allowed" : "bg-emerald-700 hover:bg-emerald-800",
                ].join(" "),
              }}
              content={{
                uploadIcon: <Icon icon="tabler:cloud-upload" className="text-2xl text-emerald-700" />,
                label: uploading ? "Uploading..." : uploadComplete ? "Upload complete" : "Drop files here or browse",
                allowedContent: "PDF, Excel, Word, Images · max 10 MB",
                button: uploading ? "Uploading..." : "Upload Files",
              }}
            />
            {showFolders && (
              <label className="mt-1.5 flex shrink-0 items-center gap-2 border-t border-emerald-200/60 pt-1.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <span className="whitespace-nowrap">
                  Save to <span className="text-red-500">*</span>
                </span>
                <select
                  value={selectedFolder}
                  disabled={uploading}
                  onChange={(e) => setSelectedFolder(e.target.value)}
                  className="h-7 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-black outline-none focus:border-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {folderNames.map((folder) => (
                    <option key={folder} value={folder}>
                      {folder}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {/* Files: the only part that scrolls */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800/90 dark:bg-[#11161D]">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-3 py-1.5 text-xs font-semibold text-black dark:border-slate-800 dark:text-slate-200">
            <span className="flex items-center gap-1.5">
              <Icon icon="tabler:files" className="text-base text-emerald-800" />
              {activeFolderFilter ? `${activeFolderFilter} (${visibleFiles.length})` : `All Files (${visibleFiles.length})`}
            </span>
            <span className="flex min-w-0 items-center gap-2">
              {moveMessage ? (
                <span className={`truncate font-semibold ${moveMessage.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}>{moveMessage.text}</span>
              ) : canMoveFiles && files.length > 0 ? (
                <span className="hidden truncate font-normal text-slate-500 lg:inline">
                  <Icon icon="tabler:drag-drop" className="mr-1 inline text-sm text-emerald-700" />
                  {draggingId ? "Drop on a folder above" : "Drag a file onto a folder to move it"}
                </span>
              ) : null}
              {activeFolderFilter && (
                <button type="button" onClick={() => setActiveFolderFilter(null)} className="shrink-0 text-emerald-700 hover:underline">
                  Show all
                </button>
              )}
            </span>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
            {loading ? (
              <p className="animate-pulse py-4 text-center text-xs text-slate-400">Loading files...</p>
            ) : visibleFiles.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                {activeFolderFilter ? `No files in "${activeFolderFilter}".` : (emptyText ?? "No files attached yet.")}
              </p>
            ) : (
              visibleFiles.map((item) => {
                const previewable = isPreviewable(item.mime_type);
                const draggable = canMoveFiles && !!item.id && movingId !== item.id;
                return (
                  <div
                    key={item.id || item.file_key || item.file_name}
                    draggable={draggable}
                    onDragStart={(event) => {
                      if (!item.id) return;
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("application/x-attachment-id", item.id);
                      setDraggingId(item.id);
                    }}
                    onDragEnd={endDrag}
                    title={draggable ? "Drag onto a folder to move this file" : undefined}
                    className={`flex items-center gap-2.5 rounded-lg border border-slate-200/80 px-2.5 py-1.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700 ${
                      draggable ? "cursor-grab active:cursor-grabbing" : ""
                    } ${draggingId === item.id ? "opacity-50 ring-1 ring-emerald-400" : ""} ${movingId === item.id ? "animate-pulse" : ""}`}
                  >
                    {draggable && <Icon icon="tabler:grip-vertical" className="-ml-1 shrink-0 text-base text-slate-400" aria-hidden />}
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-[9px] font-bold ${getFileIconColor(item.mime_type)}`}>
                      {getFileTypeLabel(item.file_name, item.mime_type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-black dark:text-slate-100" title={item.file_name}>
                        {item.file_name}
                      </p>
                      <p className="truncate text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                        {inferFolderFromFile(item, folderNames, isPartyModule)}
                        {item.file_size ? ` · ${formatFileSize(item.file_size)}` : ""}
                        {` · ${item.created_by_name || "Unknown"} · ${formatDate(item.created_at)}`}
                      </p>
                    </div>
                    {item.file_path && (
                      <a
                        href={item.file_path}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={previewable ? "View" : "Open"}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-200/70 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-400"
                      >
                        <Icon icon={previewable ? "tabler:eye" : "tabler:external-link"} className="text-sm" />
                      </a>
                    )}
                    {!readonly && item.id && (
                      <button
                        type="button"
                        onClick={() => handleDeleteClick(item)}
                        disabled={deletingId === item.id}
                        title="Delete"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-red-200/70 bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400"
                      >
                        <Icon icon={deletingId === item.id ? "tabler:loader-2" : "tabler:trash"} className={`text-sm ${deletingId === item.id ? "animate-spin" : ""}`} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {compact ? compactView : (
      <div className="space-y-4">
        {/* Section Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon
              icon="tabler:paperclip"
              className="text-emerald-800 text-3xl"
            />
            <h3 className="text-sm font-semibold text-black dark:text-slate-100">
              Attachments
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 tabular-nums">
              {files.length} {files.length === 1 ? "file" : "files"}
            </span>
          </div>

          <div className="flex items-center gap-3">
          {!readonly && (
            <button
              type="button"
              onClick={() => setManageOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-600 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-300"
              title={`Add, rename, re-order or delete folders (max ${maxFolders})`}
            >
              <Icon icon="tabler:folder-cog" className="text-base" />
              Manage folders
              <span className="tabular-nums text-[10px] font-medium text-slate-400">
                {folders.length}/{maxFolders}
              </span>
            </button>
          )}

          {activeFolderFilter && (
            <button
              type="button"
              onClick={() => setActiveFolderFilter(null)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Icon icon="tabler:arrow-left" className="text-emerald-800 text-xl" />
              <span>Show All Folders</span>
            </button>
          )}
          </div>
        </div>

        {/* Folder Cards Strip — modules with only a few folders (e.g. prospects,
            max 4) get roomier cards that fill the available width. */}
        <div className="@container">
        <div
          className={`grid gap-2 ${
            compactFolders
              ? "grid-cols-2 @xl:grid-cols-4"
              : "grid-cols-2 sm:grid-cols-4 2xl:grid-cols-8"
          }`}
        >
          {displayFolders.map((folderName) => {
            const count = folderCounts[folderName.toLowerCase()] || 0;
            const isSelectedFilter = activeFolderFilter === folderName;
            // Only folders set up for the module take files
            const canDrop = !!draggingId && folderNames.includes(folderName);
            const isDropTarget = canDrop && dropFolder === folderName;

            return (
              <button
                key={folderName}
                type="button"
                onDragOver={(event) => {
                  if (!canDrop) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (dropFolder !== folderName) setDropFolder(folderName);
                }}
                onDragLeave={() => {
                  if (dropFolder === folderName) setDropFolder(null);
                }}
                onDrop={(event) => {
                  if (!canDrop) return;
                  event.preventDefault();
                  const fileId = event.dataTransfer.getData("application/x-attachment-id") || draggingId;
                  endDrag();
                  if (fileId) void moveFile(fileId, folderName);
                }}
                onClick={() => {
                  setSelectedFolder(folderName);
                  setActiveFolderFilter((prev) =>
                    prev === folderName ? null : folderName,
                  );
                }}
                title={`${folderName} (${count} ${count === 1 ? "file" : "files"})`}
                className={`${cardClass} ${compactFolders ? "px-3 py-2.5" : "px-2.5 py-2"} flex items-center gap-2 text-left group min-w-0 hover:border-emerald-600/60 dark:hover:border-emerald-500/60 ${
                  isDropTarget
                    ? "ring-2 ring-emerald-500 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 scale-[1.02]"
                    : canDrop
                      ? "border-dashed border-emerald-400 dark:border-emerald-700"
                      : isSelectedFilter
                        ? "ring-1 ring-emerald-600 dark:ring-emerald-500 border-emerald-600/70 dark:border-emerald-500/70 bg-emerald-50/20 dark:bg-emerald-950/20"
                        : ""
                }`}
              >
                <div className="w-7 h-7 shrink-0 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center">
                  <Icon
                    icon={isDropTarget ? "tabler:folder-down" : isSelectedFilter ? "tabler:folder-open" : "tabler:folder"}
                    className="text-emerald-800 dark:text-emerald-400 text-base"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-[13px] font-semibold leading-4 text-black dark:text-slate-100">
                    {folderName}
                  </p>
                  <p className="text-[10px] leading-4 text-slate-500 dark:text-slate-400 tabular-nums">
                    {count} {count === 1 ? "file" : "files"}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
        </div>

        {(canMoveFiles && files.length > 0) || moveMessage ? (
          <div className="flex min-h-5 items-center gap-1.5 text-[11px]">
            {moveMessage ? (
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  moveMessage.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                }`}
              >
                <Icon icon={moveMessage.tone === "ok" ? "tabler:circle-check" : "tabler:alert-circle"} className="text-sm" />
                {moveMessage.text}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <Icon icon="tabler:drag-drop" className="text-sm text-emerald-700 dark:text-emerald-500" />
                {draggingId ? "Drop the file on a folder to move it there." : "Drag a file onto a folder to move it."}
              </span>
            )}
          </div>
        ) : null}

        {(() => {
          const filesHeader = (
            <span>
              {activeFolderFilter
                ? `Folder: ${activeFolderFilter} (${visibleFiles.length})`
                : `All Files (${visibleFiles.length})`}
            </span>
          );

          const fileItems = (
            <>
          {loading ? (
            <p className="text-sm text-slate-400 text-center py-8 animate-pulse">
              Scanning file directories...
            </p>
          ) : visibleFiles.length === 0 ? (
            <div className="text-center py-10 border border-dashed rounded-xl border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-[#11161D]/50 text-slate-400 text-sm">
              {activeFolderFilter
                ? `No attachments found in "${activeFolderFilter}".`
                : "No active asset attachments verified for this record link."}
            </div>
          ) : (
            visibleFiles.map((item) => {
              const previewable = isPreviewable(item.mime_type);
              const folderLabel = inferFolderFromFile(
                item,
                folderNames,
                isPartyModule,
              );

              const draggable = canMoveFiles && !!item.id && movingId !== item.id;

              return (
                <div
                  key={item.id || item.file_key || item.file_name}
                  draggable={draggable}
                  onDragStart={(event) => {
                    if (!item.id) return;
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("application/x-attachment-id", item.id);
                    setDraggingId(item.id);
                  }}
                  onDragEnd={endDrag}
                  title={draggable ? "Drag onto a folder to move this file" : undefined}
                  className={`${cardClass} p-3.5 transition-colors hover:border-slate-300 dark:hover:border-slate-700 ${
                    draggable ? "cursor-grab active:cursor-grabbing" : ""
                  } ${draggingId === item.id ? "opacity-50 ring-1 ring-emerald-400" : ""} ${
                    movingId === item.id ? "animate-pulse" : ""
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {draggable && (
                        <Icon
                          icon="tabler:grip-vertical"
                          className="-ml-1 shrink-0 text-lg text-slate-400"
                          aria-hidden
                        />
                      )}
                      <div
                        className={`w-10 h-10 rounded-lg border flex items-center justify-center text-[10px] font-bold tracking-tight shrink-0 ${getFileIconColor(
                          item.mime_type,
                        )}`}
                      >
                        {getFileTypeLabel(item.file_name, item.mime_type)}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p
                            className="text-sm font-semibold text-black dark:text-slate-100 truncate"
                            title={item.file_name}
                          >
                            {item.file_name}
                          </p>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-black dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                            {folderLabel}
                          </span>
                        </div>

                        <p className="text-[11px] text-black dark:text-slate-400 truncate mt-0.5 tabular-nums">
                          {item.mime_type || "Document"}
                          {item.file_size
                            ? ` • ${formatFileSize(item.file_size)}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.file_path && (
                        <a
                          href={item.file_path}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-950 border border-emerald-200/70 dark:border-emerald-800/60 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          <Icon
                            icon={
                              previewable
                                ? "tabler:eye"
                                : "tabler:external-link"
                            }
                            className="w-3.5 h-3.5"
                          />
                          <span>{previewable ? "View" : "Open"}</span>
                        </a>
                      )}

                      {!readonly && item.id && (
                        <button
                          type="button"
                          onClick={() => handleDeleteClick(item)}
                          disabled={deletingId === item.id}
                          className="inline-flex items-center gap-1 text-sm font-semibold text-red-600 hover:text-red-700 dark:text-red-400 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950 border border-red-200/70 dark:border-red-900/60 px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Icon icon="tabler:trash" className="text-emerald-800 text-xl" />
                          <span>
                            {deletingId === item.id ? "Deleting..." : "Delete"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px] text-black dark:text-slate-400">
                    <div className="flex items-center gap-1.5">
                      <Icon
                        icon="tabler:user"
                        className="text-emerald-800 text-xl"
                      />
                      <span>
                        Created by:{" "}
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {item.created_by_name ||
                            (item.created_by
                              ? `User ${item.created_by}`
                              : "Unknown")}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 tabular-nums">
                      <Icon
                        icon="tabler:calendar-clock"
                        className="text-emerald-800 text-xl"
                      />
                      <span>
                        Created on:{" "}
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {formatDate(item.created_at)}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
            </>
          );

          const uploadCard = (
          <div
            className={`rounded-xl border border-dashed border-emerald-400/80 dark:border-emerald-800/80 bg-emerald-50/15 dark:bg-[#11161D] transition-colors ${
              sideBySide ? "h-full flex flex-col p-4" : "p-5"
            }`}
          >
            <div className={sideBySide ? "flex-1 min-h-0 flex items-center justify-center" : ""}>
            <UploadDropzone
              className="custom-attachment ut-button:bg-emerald-700 ut-button:hover:bg-emerald-800 ut-button:dark:bg-emerald-600 ut-button:dark:hover:bg-emerald-500 ut-button:text-white ut-button:text-sm ut-button:font-semibold ut-button:rounded-lg ut-button:px-4 ut-button:py-2 ut-label:text-emerald-700 ut-label:dark:text-emerald-400 ut-allowed-content:text-black ut-allowed-content:dark:text-slate-400"
              endpoint="attachmentUploader"
              input={{
                module,
                recordId,
                folder: selectedFolder,
              }}
              config={{ mode: "auto" }}
              onUploadBegin={() => {
                setUploading(true);
                setUploadComplete(false);
                onRequestEdit?.();
              }}
              onClientUploadComplete={() => {
                setUploading(false);
                setUploadComplete(true);
                loadFiles();
                window.setTimeout(() => {
                  setUploadComplete(false);
                }, 2500);
              }}
              onUploadError={(error: Error) => {
                setUploading(false);
                setUploadComplete(false);
                console.error(`Upload error: ${error.message}`);
              }}
              appearance={{
                container: "w-full border-0 bg-transparent p-0 gap-2",
                label:
                  "text-sm font-bold text-black dark:text-slate-100 cursor-pointer",
                uploadIcon: "h-9 w-9 text-emerald-700 dark:text-emerald-400",
                allowedContent:
                  "text-[11px] text-black dark:text-slate-400",
                button: [
                  "h-9",
                  "px-4",
                  "rounded-lg",
                  "text-sm",
                  "font-semibold",
                  "text-white",
                  "shadow-2xs",
                  "transition-colors",
                  !uploading && !uploadComplete
                    ? "bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                    : "",
                  uploading ? "bg-slate-400 cursor-not-allowed" : "",
                  uploadComplete ? "bg-emerald-600 hover:bg-emerald-700" : "",
                ]
                  .filter(Boolean)
                  .join(" "),
              }}
              content={{
                uploadIcon: (
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                    <Icon icon="tabler:cloud-upload" className="text-emerald-800 text-xl" />
                  </div>
                ),
                label: uploading
                  ? "Uploading..."
                  : uploadComplete
                    ? "Upload Complete"
                    : "Upload Files",
                allowedContent:
                  "Drag & drop files here or click to browse • PDF, Excel, Word, Images (max 10 MB)",
                button: uploading ? "Uploading..." : "Upload Files",
              }}
            />

            </div>

            {/* Save to Folder Selector Bar */}
            <div className={`${sideBySide ? "mt-3" : "mt-4"} pt-3.5 border-t border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
              <div className="flex items-center gap-2.5 flex-1 max-w-sm">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  Save to Folder <span className="text-red-500">*</span>
                </label>
                <div className="relative flex-1">
                  {/* <Icon
                    icon="tabler:folder"
                    className="text-emerald-800 text-xl"
                  /> */}
                  <select
                    value={selectedFolder}
                    disabled={uploading}
                    onChange={(e) => setSelectedFolder(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium text-black dark:text-slate-100 outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
                  >
                    {folderNames.map((folder) => (
                      <option key={folder} value={folder}>
                        {folder}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-black dark:text-slate-400">
                <Icon
                  icon="tabler:folder-check"
                  className="text-emerald-800 text-xl"
                />
                <span>
                  Target folder:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedFolder}
                  </strong>
                </span>
              </div>
            </div>
          </div>
          );

          if (sideBySide) {
            /* Parties and order documents: upload and listing side by side, same height, scrolling */
            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:h-[460px]">
                <div className="min-h-0 lg:h-full">{uploadCard}</div>
                <div
                  className={`${cardClass} min-h-0 max-h-[460px] lg:max-h-none lg:h-full flex flex-col overflow-hidden`}
                >
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 text-sm font-semibold text-black dark:text-slate-200">
                    <span className="flex items-center gap-2">
                      <Icon icon="tabler:files" className="text-emerald-800 text-lg" />
                      {filesHeader}
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
                    {fileItems}
                  </div>
                </div>
              </div>
            );
          }

          return (
            <>
              {!readonly && uploadCard}

              {/* Files List */}
              <div
                className={`space-y-2.5 ${
                  isPartyModule ? "max-h-[460px] overflow-y-auto pr-1" : ""
                }`}
              >
                <div className="flex items-center justify-between text-sm text-black dark:text-slate-400 px-1">
                  {filesHeader}
                </div>
                {fileItems}
              </div>
            </>
          );
        })()}
      </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs"
          onClick={handleCancelDelete}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-attachment-title"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#11161D] border border-slate-200 dark:border-slate-800 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="p-6">
              <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-100 dark:bg-red-950/50">
                  <Icon
                    icon="tabler:trash"
                    className="text-emerald-800 text-xl"
                  />
                </div>

                <div className="min-w-0">
                  <h2
                    id="delete-attachment-title"
                    className="text-base font-semibold text-black dark:text-slate-100"
                  >
                    Delete attachment?
                  </h2>

                  <p className="mt-1 text-sm text-black dark:text-slate-400 leading-5">
                    Are you sure you want to delete this attachment? This action
                    cannot be undone.
                  </p>
                </div>
              </div>

              {deleteTarget.file_name && (
                <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {deleteTarget.file_name}
                  </p>

                  {deleteTarget.mime_type && (
                    <p className="mt-0.5 text-[11px] text-slate-400 dark:text-black truncate">
                      {deleteTarget.mime_type}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 px-6 py-3.5 rounded-b-2xl">
              <button
                type="button"
                onClick={handleCancelDelete}
                disabled={!!deletingId}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={!!deletingId}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {deletingId ? "Deleting..." : "Delete Attachment"}
              </button>
            </div>
          </div>
        </div>
      )}

      {manageOpen && (
        <AttachmentFolderManager
          module={module}
          folders={folders}
          isPartyModule={isPartyModule}
          maxFolders={maxFolders}
          maxNameLength={maxNameLength}
          onClose={() => setManageOpen(false)}
          onChanged={async () => {
            /* renames / deletes also move files between folders */
            await Promise.all([loadFolders(), loadFiles()]);
          }}
        />
      )}
    </>
  );
}
