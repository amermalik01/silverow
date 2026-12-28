// app/components/portal/documents/documentStatus.ts
// Whether a document is still good, about to run out or has run out, and the rows picked by the page's filters.

import { addDays, format, parseISO, subDays } from "date-fns";

import { DOCUMENT_CATEGORIES, type MyDocument } from "@/types/hr/employee-document";

/** "Expiring soon" and "Recently added" both look this many days ahead or back. */
export const WINDOW_DAYS = 30;

/** Valid: has an expiry date still ahead. Active: never runs out. */
export type DocumentStatus = "active" | "valid" | "expiring" | "expired";

export const DOCUMENT_STATUS: Record<DocumentStatus, { label: string; icon: string; className: string }> = {
  active: {
    label: "Active",
    icon: "tabler:circle-check",
    className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  valid: {
    label: "Valid",
    icon: "tabler:circle-check",
    className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  expiring: {
    label: "Expiring",
    icon: "tabler:clock",
    className: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  },
  expired: {
    label: "Expired",
    icon: "tabler:alert-circle",
    className: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
  },
};

export function documentStatus(doc: MyDocument, today: string): DocumentStatus {
  if (!doc.expiry_date) return "active";
  if (doc.expiry_date < today) return "expired";
  return doc.expiry_date <= format(addDays(parseISO(today), WINDOW_DAYS), "yyyy-MM-dd") ? "expiring" : "valid";
}

export function isRecentlyAdded(doc: MyDocument, today: string): boolean {
  return parseISO(doc.created_at) >= subDays(parseISO(today), WINDOW_DAYS);
}

export interface DocumentFilters {
  search: string;
  category: string;
  status: DocumentStatus | "recent" | "";
  expiry: "dated" | "undated" | "";
}

export const NO_FILTERS: DocumentFilters = { search: "", category: "", status: "", expiry: "" };

export function filterDocuments(docs: MyDocument[], f: DocumentFilters, today: string): MyDocument[] {
  const search = f.search.trim().toLowerCase();

  return docs.filter(
    (d) =>
      (!search || d.file_name.toLowerCase().includes(search)) &&
      (!f.category || d.category === f.category) &&
      (!f.status || (f.status === "recent" ? isRecentlyAdded(d, today) : documentStatus(d, today) === f.status)) &&
      (!f.expiry || (f.expiry === "dated") === (d.expiry_date !== null)),
  );
}

export type DocumentSort = { key: "name" | "added" | "expiry"; dir: "asc" | "desc" };

export function sortDocuments(docs: MyDocument[], { key, dir }: DocumentSort): MyDocument[] {
  const value = (d: MyDocument) =>
    key === "name" ? d.file_name.toLowerCase() : key === "added" ? d.created_at : d.expiry_date;

  return [...docs].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    // No expiry date always goes last.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (dir === "asc" ? 1 : -1) * x.localeCompare(y);
  });
}

/** Categories that have files, in the usual order, with how many each has. */
export function documentCategories(docs: MyDocument[]): { name: string; count: number }[] {
  const names = [...new Set([...DOCUMENT_CATEGORIES, ...docs.map((d) => d.category)])];
  return names
    .map((name) => ({ name, count: docs.filter((d) => d.category === name).length }))
    .filter((c) => c.count > 0);
}

/** The documents people look for most. Each one shows only when there really is such a file. */
export function quickDocuments(docs: MyDocument[]): { label: string; doc: MyDocument }[] {
  const newestFirst = sortDocuments(docs, { key: "added", dir: "desc" });
  const wanted: { label: string; match: (d: MyDocument) => boolean }[] = [
    { label: "Employment Contract", match: (d) => d.category === "Contracts" },
    { label: "Latest Payslip", match: (d) => /pay[\s_-]*slip/i.test(d.file_name) },
    { label: "P60 / Tax Certificate", match: (d) => /p60|p45|tax/i.test(d.file_name) },
    { label: "Company Policy", match: (d) => d.category === "Policies" },
  ];

  return wanted.flatMap(({ label, match }) => {
    const doc = newestFirst.find(match);
    return doc ? [{ label, doc }] : [];
  });
}
