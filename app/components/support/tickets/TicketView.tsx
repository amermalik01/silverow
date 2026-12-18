// app/components/support/tickets/TicketView.tsx
// One ticket: header (status, priority) and tabs — Details, Communication, Parts & Service,
// Warranty, Attachments, History. The tab is kept in the address (?tab=), so it can be linked.

"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { UndoRedoButtons } from "@/components/ui/undo-redo";
import { usePermissions } from "@/lib/hooks/usePermissions";
import {
  TICKET_PAGE_TABS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketPageTab,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/support/ticket-options";
import type { SupportTicketDetail } from "@/types/support/ticket";

import { PRIORITY_BADGE, PRIORITY_DOT, STATUS_BADGE, STATUS_DOT, cardClass, fetchData, secondaryButtonClass } from "./ticketUi";
import { useTicketQuickChange } from "./useTicketQuickChange";
import { Picker, ProductImage } from "./page/pageUi";
import DetailsTab from "./page/DetailsTab";
import CommunicationTab from "./page/CommunicationTab";
import PartsServiceTab from "./page/PartsServiceTab";
import WarrantyTab from "./page/WarrantyTab";
import TicketAttachmentsTab from "./page/TicketAttachmentsTab";
import HistoryTab from "./page/HistoryTab";

const TAB_META: Record<TicketPageTab, { label: string; icon: string }> = {
  details: { label: "Details", icon: "solar:document-text-linear" },
  communication: { label: "Communication", icon: "solar:chat-round-line-linear" },
  parts: { label: "Parts & Service", icon: "solar:settings-minimalistic-linear" },
  warranty: { label: "Warranty", icon: "solar:shield-check-linear" },
  attachments: { label: "Attachments", icon: "solar:paperclip-linear" },
  history: { label: "History", icon: "solar:clock-circle-linear" },
};

const isTab = (value: string | null): value is TicketPageTab =>
  value !== null && (TICKET_PAGE_TABS as readonly string[]).includes(value);

export default function TicketView({ slug, id }: { slug: string; id: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { can } = usePermissions();
  const quick = useTicketQuickChange();
  const canEdit = can("support_ticket.edit");

  const tabParam = searchParams.get("tab");
  const tab: TicketPageTab = isTab(tabParam) ? tabParam : "details";

  const openTab = (next: TicketPageTab, extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ ...(next === "details" ? {} : { tab: next }), ...extra });
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const { data: t, error } = useSWR<SupportTicketDetail, Error>(`/api/support/tickets/${id}`, fetchData<SupportTicketDetail>);

  const listHref = `/${slug}/support/tickets`;

  if (error) {
    return (
      <div className="space-y-4">
        <Breadcrumbs items={[{ label: "Support" }, { label: "Tickets", href: listHref }, { label: "Ticket" }]} />
        <div className={`${cardClass} p-10 text-center`}>
          <Icon icon="solar:ticket-linear" className="mx-auto text-4xl text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">{error.message}</p>
          <Link href={listHref} className={`${secondaryButtonClass} mt-4`}>
            <Icon icon="tabler:arrow-left" className="text-base" />
            Back to tickets
          </Link>
        </div>
      </div>
    );
  }

  if (!t) {
    return (
      <div className="space-y-4">
        <div className="h-11 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-36 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="h-64 animate-pulse rounded-xl bg-slate-100 xl:col-span-7 dark:bg-slate-800" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-100 xl:col-span-5 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  const counts: Partial<Record<TicketPageTab, number>> = {
    communication: t.communication_count,
    attachments: t.attachment_count,
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Support" }, { label: "Tickets", href: listHref }, { label: t.ticket_no }]} />

      {/* HEADER + TABS */}
      <section className={cardClass}>
        <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <ProductImage
              src={t.item_image}
              alt={t.product_name ?? "Product"}
              className="flex h-16 w-16 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              iconClass="text-4xl"
            />
            <div className="min-w-0">
              <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                <span className="rounded-md bg-emerald-50 px-2.5 py-0.5 text-lg font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  #{t.ticket_no}
                </span>
                <span className="min-w-0 break-words">{t.subject}</span>
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Icon icon="tabler:user" className="text-lg text-slate-500" />
                  {t.customer_name}
                </span>
                {(t.serial_no || t.product_name) && (
                  <span className="inline-flex items-center gap-1.5">
                    <Icon icon="tabler:package" className="text-lg text-slate-500" />
                    {t.serial_no ?? t.product_name}
                    {t.serial_no && t.product_name && ` (${t.product_name})`}
                  </span>
                )}
                {t.email && (
                  <a href={`mailto:${t.email}`} className="inline-flex items-center gap-1.5 hover:text-emerald-700">
                    <Icon icon="tabler:mail" className="text-lg text-slate-500" />
                    {t.email}
                  </a>
                )}
                {t.phone && (
                  <a href={`tel:${t.phone}`} className="inline-flex items-center gap-1.5 hover:text-emerald-700">
                    <Icon icon="tabler:phone" className="text-lg text-slate-500" />
                    {t.phone}
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <UndoRedoButtons history={quick.history} />}
            <Picker<TicketPriority>
              value={t.priority}
              options={TICKET_PRIORITIES}
              badge={PRIORITY_BADGE[t.priority]}
              dot={PRIORITY_DOT}
              label="Change priority"
              disabled={!canEdit}
              onPick={(priority) => void quick.change(t, { priority })}
            />
            <Picker<TicketStatus>
              value={t.status}
              options={TICKET_STATUSES}
              badge={STATUS_BADGE[t.status]}
              dot={STATUS_DOT}
              label="Change status"
              disabled={!canEdit}
              onPick={(status) => void quick.change(t, { status })}
            />
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="Ticket sections"
          className="flex gap-1 overflow-x-auto overflow-y-hidden border-t border-slate-100 px-3 dark:border-slate-800"
        >
          {TICKET_PAGE_TABS.map((key) => {
            const active = key === tab;
            const count = counts[key];
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => openTab(key)}
                className={`relative flex shrink-0 items-center gap-2 px-4 py-3.5 text-sm font-semibold transition ${
                  active
                    ? "text-emerald-800 dark:text-emerald-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <Icon icon={TAB_META[key].icon} className="text-lg" />
                {TAB_META[key].label}
                {count !== undefined && count > 0 && <span className="font-medium">({count})</span>}
                {active && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t bg-emerald-700" />}
              </button>
            );
          })}
        </nav>
      </section>

      {tab === "details" && (
        <DetailsTab
          ticket={t}
          slug={slug}
          canEdit={canEdit}
          onQuickChange={quick.change}
          onOpenTab={openTab}
        />
      )}
      {tab === "communication" && (
        <CommunicationTab ticket={t} canEdit={canEdit} compose={searchParams.get("compose")} />
      )}
      {tab === "parts" && <PartsServiceTab ticket={t} listHref={listHref} canEdit={canEdit} />}
      {tab === "warranty" && <WarrantyTab ticket={t} canEdit={canEdit} history={quick.history} />}
      {tab === "attachments" && <TicketAttachmentsTab ticket={t} canEdit={canEdit} />}
      {tab === "history" && <HistoryTab ticket={t} />}
    </div>
  );
}
