"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { formatDistanceToNow, parseISO } from "date-fns";
import useSWR, { mutate as globalMutate } from "swr";

import { cardClass, fetchData, initials } from "@/app/components/hr/leaves/leaveUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  APPROVAL_DOCUMENTS,
  APPROVAL_DOC_MAP,
  type ApprovalDocumentType,
  type ApprovalInboxResponse,
  type ApprovalRequestDetail,
  type ApprovalStatus,
} from "@/types/approvals";

import ApprovalDetailPanel, { APPROVAL_STATUS_STYLES } from "./ApprovalDetailPanel";

type StatusTab = "pending" | "approved" | "rejected" | "all";

const STATUS_TABS: { id: StatusTab; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

export default function MyApprovals() {
  const params = useParams<{ slug: string }>();
  const [status, setStatus] = useState<StatusTab>("pending");
  const [docType, setDocType] = useState<ApprovalDocumentType | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    p.set("status", status);
    p.set("document_type", docType);
    if (search.trim()) p.set("search", search.trim());
    return `/api/me/approvals?${p.toString()}`;
  }, [status, docType, search]);

  const { data, error, isLoading, mutate } = useSWR<ApprovalInboxResponse, Error>(
    query,
    fetchData<ApprovalInboxResponse>,
  );

  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const summary = data?.summary ?? { pending: 0, approved: 0, rejected: 0, total: 0 };

  const activeSelectedId = useMemo(() => {
    if (!items.length) return null;
    return selectedId && items.some((i) => i.id === selectedId) ? selectedId : items[0].id;
  }, [items, selectedId]);

  const { data: detail, error: detailError, mutate: mutateDetail } = useSWR<ApprovalRequestDetail, Error>(
    activeSelectedId ? `/api/me/approvals/${activeSelectedId}` : null,
    fetchData<ApprovalRequestDetail>,
  );

  const handleDecided = async (updated: ApprovalRequestDetail) => {
    await mutateDetail(updated, { revalidate: false });
    await mutate();
    await globalMutate("/api/me/approvals/count");
  };

  const statCards: { label: string; value: number; icon: string; iconClass: string; tab?: StatusTab }[] = [
    {
      label: "Pending Action",
      value: summary.pending,
      icon: "tabler:clock-hour-4",
      iconClass: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
      tab: "pending",
    },
    {
      label: "Approved",
      value: summary.approved,
      icon: "tabler:circle-check",
      iconClass: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
      tab: "approved",
    },
    {
      label: "Rejected",
      value: summary.rejected,
      icon: "tabler:circle-x",
      iconClass: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
      tab: "rejected",
    },
    {
      label: "Total Assigned",
      value: summary.total,
      icon: "tabler:inbox",
      iconClass: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
      tab: "all",
    },
  ];

  const selectItem = (id: string) => {
    setSelectedId(id);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileOpen(true);
    }
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "My Profile", href: `/${params.slug}/profile` }, { label: "Approvals" }]} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:shield-check" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Approvals
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Review requests assigned to you, approve or reject them, and track every decision.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void mutate();
            void mutateDetail();
            void globalMutate("/api/me/approvals/count");
          }}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Icon icon="tabler:refresh" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {statCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => card.tab && setStatus(card.tab)}
            className={cn(
              cardClass,
              "flex items-center gap-3 p-4 text-left transition-all hover:border-emerald-300",
              status === card.tab && "border-emerald-500 ring-1 ring-emerald-500/30",
            )}
          >
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1", card.iconClass)}>
              <Icon icon={card.icon} className="text-xl" />
            </span>
            <div>
              <div className="text-2xl font-bold leading-none text-slate-900 dark:text-white">
                {card.value}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                {card.label}
              </div>
            </div>
          </button>
        ))}
      </div>

      <div className={`${cardClass} flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/80 p-1 dark:bg-slate-950">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatus(t.id)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                status === t.id
                  ? "bg-white text-emerald-800 shadow-sm dark:bg-slate-900 dark:text-emerald-300"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200",
              )}
            >
              {t.label}
              {t.id === "pending" && summary.pending > 0 && (
                <span className="ml-1.5 rounded-full bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {summary.pending}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={docType}
            onChange={(e) => setDocType(e.target.value as ApprovalDocumentType | "all")}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All document types</option>
            {APPROVAL_DOCUMENTS.map((d) => (
              <option key={d.type} value={d.type}>
                {d.label}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-56">
            <Icon
              icon="tabler:search"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee or ref…"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {error ? (
        <div className={`${cardClass} p-8 text-center text-sm text-rose-600`}>{error.message}</div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
          <div className={`${cardClass} overflow-hidden`}>
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Requests ({items.length})
            </div>

            {isLoading ? (
              <div className="space-y-2 p-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <Icon icon="tabler:checks" className="text-2xl" />
                </span>
                <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  {status === "pending" ? "All caught up" : "No requests found"}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {status === "pending"
                    ? "There are no approval requests waiting for you right now."
                    : "Try switching tabs or adjusting your search filters."}
                </p>
              </div>
            ) : (
              <div className="max-h-[680px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                {items.map((item) => {
                  const selected = item.id === activeSelectedId;
                  const meta = APPROVAL_DOC_MAP[item.document_type];
                  const badge = APPROVAL_STATUS_STYLES[item.status as ApprovalStatus];

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectItem(item.id)}
                      className={cn(
                        "flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors",
                        selected
                          ? "bg-emerald-50/70 dark:bg-emerald-950/30"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/40",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold",
                          selected
                            ? "bg-emerald-800 text-white dark:bg-emerald-600"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
                        )}
                      >
                        {initials(item.requester_name || meta.label)}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {item.requester_name || "Employee"}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-slate-400">
                            {formatDistanceToNow(parseISO(item.created_at), { addSuffix: true })}
                          </span>
                        </div>

                        <div className="mt-0.5 truncate text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                          {item.title}
                        </div>

                        {item.summary && (
                          <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {item.summary}
                          </div>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <Icon icon={meta.icon} className="text-[11px]" />
                            {item.record_no}
                          </span>
                          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1", badge.badge)}>
                            {badge.label}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className={`${cardClass} hidden min-h-[420px] p-5 lg:block`}>
            {!activeSelectedId ? (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
                <Icon icon="tabler:file-search" className="text-4xl text-slate-300 dark:text-slate-700" />
                <p className="mt-2 text-sm font-medium text-slate-500">
                  Select a request to review details and take action.
                </p>
              </div>
            ) : detailError ? (
              <div className="p-6 text-center text-sm text-rose-600">{detailError.message}</div>
            ) : !detail || detail.id !== activeSelectedId ? (
              <div className="h-80 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />
            ) : (
              <ApprovalDetailPanel key={detail.id} detail={detail} onDecided={(u) => void handleDecided(u)} />
            )}
          </div>
        </div>
      )}

      <Dialog open={mobileOpen && Boolean(detail)} onOpenChange={setMobileOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogTitle className="sr-only">Approval request details</DialogTitle>
          <DialogDescription className="sr-only">Review request details and approve or reject</DialogDescription>
          {detail && (
            <ApprovalDetailPanel
              key={detail.id}
              detail={detail}
              onDecided={(u) => {
                void handleDecided(u);
                setMobileOpen(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
