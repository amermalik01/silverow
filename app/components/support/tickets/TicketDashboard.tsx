// app/components/support/tickets/TicketDashboard.tsx

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { UndoRedoButtons } from "@/components/ui/undo-redo";
import { usePermissions } from "@/lib/hooks/usePermissions";
import {
  TICKET_PRIORITIES,
  TICKET_RANGES,
  TICKET_RANGE_LABELS,
  TICKET_STATUSES,
  TICKET_TYPES,
  type TicketPriority,
  type TicketRange,
  type TicketStatus,
  type TicketTab,
  type TicketType,
} from "@/lib/support/ticket-options";
import type { SupportTicketPage, SupportTicketSummary } from "@/types/support/ticket";

import ConnectEmailDialog from "./ConnectEmailDialog";
import TicketTable from "./TicketTable";
import { useTicketQuickChange } from "./useTicketQuickChange";
import {
  cardClass,
  fetchData,
  inputClass,
  outlineButtonClass,
  primaryButtonClass,
  selectClass,
} from "./ticketUi";

const TABS: { key: TicketTab; label: string }[] = [
  { key: "all", label: "All Tickets" },
  { key: "mine", label: "My Tickets" },
  { key: "warranty", label: "Warranty" },
  { key: "service", label: "Service" },
  { key: "open", label: "Open" },
  { key: "resolved", label: "Resolved" },
];

interface Filters {
  tab: TicketTab;
  type: TicketType | "";
  priority: TicketPriority | "";
  status: TicketStatus | "";
  range: TicketRange;
  search: string;
  page: number;
}

const DEFAULT_FILTERS: Filters = { tab: "all", type: "", priority: "", status: "", range: "30d", search: "", page: 1 };

function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  allLabel = "All",
  icon,
}: {
  label: string;
  value: T | "";
  options: readonly T[];
  onChange: (value: T | "") => void;
  allLabel?: string;
  icon?: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      {icon && (
        <Icon icon={icon} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500" />
      )}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T | "")}
        className={`${selectClass} ${icon ? "pl-9" : ""}`}
      >
        <option value="">{`${label}: ${allLabel}`}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {`${label}: ${o}`}
          </option>
        ))}
      </select>
      <Icon
        icon="tabler:chevron-down"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
      />
    </label>
  );
}

export default function TicketDashboard({ slug, createdNo }: { slug: string; createdNo: string | null }) {
  const router = useRouter();
  const { can } = usePermissions();
  const quick = useTicketQuickChange();

  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const [connectOpen, setConnectOpen] = useState(false);
  const [bannerNo, setBannerNo] = useState(createdNo);

  /* Search waits for a pause in typing. */
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((f) => (f.search === searchInput.trim() ? f : { ...f, search: searchInput.trim(), page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const update = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  const query = new URLSearchParams({ tab: filters.tab, range: filters.range, page: String(filters.page) });
  if (filters.type) query.set("type", filters.type);
  if (filters.priority) query.set("priority", filters.priority);
  if (filters.status) query.set("status", filters.status);
  if (filters.search) query.set("search", filters.search);

  const { data: summary } = useSWR<SupportTicketSummary>(
    `/api/support/tickets/summary?range=${filters.range}`,
    fetchData<SupportTicketSummary>,
  );

  const {
    data: tickets,
    error,
    isLoading,
  } = useSWR<SupportTicketPage, Error>(`/api/support/tickets?${query.toString()}`, fetchData<SupportTicketPage>, {
    keepPreviousData: true,
  });

  const canCreate = can("support_ticket.create");
  const canEdit = can("support_ticket.edit");

  const closeBanner = () => {
    setBannerNo(null);
    router.replace(`/${slug}/support/tickets`, { scroll: false });
  };

  const stats = [
    {
      label: "Total Tickets",
      value: summary?.total,
      icon: "solar:ticket-linear",
      tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
      onClick: () => update({ tab: "all", status: "" }),
    },
    {
      label: "Open",
      value: summary?.open,
      icon: "solar:refresh-circle-linear",
      tone: "bg-sky-50 text-sky-600 dark:bg-sky-950/40 dark:text-sky-300",
      onClick: () => update({ tab: "open", status: "" }),
    },
    {
      label: "In Progress",
      value: summary?.inProgress,
      icon: "solar:clock-circle-linear",
      tone: "bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-300",
      onClick: () => update({ tab: "all", status: "In Progress" }),
    },
    {
      label: "Resolved",
      value: summary?.resolved,
      icon: "solar:check-read-linear",
      tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
      onClick: () => update({ tab: "resolved", status: "" }),
    },
  ];

  const createButton = canCreate ? (
    <Link href={`/${slug}/support/tickets/new`} className={primaryButtonClass}>
      <Icon icon="tabler:plus" className="text-base" />
      Create Ticket
    </Link>
  ) : null;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Support" }, { label: "Tickets" }]} />

      {/* HEADER */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="solar:headphones-round-linear" className="text-3xl" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Support Tickets</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Manage customer enquiries, warranty cases and service requests.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && <UndoRedoButtons history={quick.history} />}
          {canEdit && (
            <button type="button" onClick={() => setConnectOpen(true)} className={outlineButtonClass}>
              <Icon icon="solar:letter-linear" className="text-lg" />
              Connect Email
            </button>
          )}
          {createButton}
        </div>
      </div>

      {/* JUST CREATED */}
      {bannerNo && (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/30">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 dark:bg-slate-900">
            <Icon icon="solar:check-circle-linear" className="text-2xl" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">New Ticket Created</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Ticket <span className="font-semibold text-slate-900 dark:text-slate-100">{bannerNo}</span> has been
              added to the list.
            </p>
          </div>
          <button
            type="button"
            onClick={closeBanner}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-900 dark:hover:bg-slate-900"
          >
            <Icon icon="tabler:x" className="text-lg" />
          </button>
        </div>
      )}

      {/* STATS */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={s.onClick}
            className={`${cardClass} flex items-center gap-4 p-4 text-left transition hover:border-emerald-400 hover:shadow`}
          >
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${s.tone}`}>
              <Icon icon={s.icon} className="text-2xl" />
            </span>
            <span className="min-w-0">
              <span className="block text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {s.value === undefined ? (
                  <span className="inline-block h-6 w-10 animate-pulse rounded bg-slate-100 align-middle dark:bg-slate-800" />
                ) : (
                  s.value
                )}
              </span>
              <span className="block truncate text-sm text-slate-600 dark:text-slate-400">{s.label}</span>
            </span>
          </button>
        ))}
      </div>

      {/* LIST */}
      <section className={`${cardClass} p-4`}>
        <div className="-mt-1 mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-100 dark:border-slate-800">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => update({ tab: t.key })}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 pb-2.5 pt-1 text-sm font-semibold transition ${
                filters.tab === t.key
                  ? "border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(240px,1.4fr)_repeat(3,minmax(150px,1fr))_minmax(170px,1fr)]">
          <label className="relative block">
            <span className="sr-only">Search tickets</span>
            <Icon
              icon="tabler:search"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by Ticket No., Customer, Email or Subject..."
              className={`${inputClass} pl-9`}
            />
          </label>
          <FilterSelect label="Ticket Type" value={filters.type} options={TICKET_TYPES} onChange={(type) => update({ type })} />
          <FilterSelect
            label="Priority"
            value={filters.priority}
            options={TICKET_PRIORITIES}
            onChange={(priority) => update({ priority })}
          />
          <FilterSelect label="Status" value={filters.status} options={TICKET_STATUSES} onChange={(status) => update({ status })} />
          <label className="relative block">
            <span className="sr-only">Date range</span>
            <Icon
              icon="solar:calendar-linear"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500"
            />
            <select
              value={filters.range}
              onChange={(e) => update({ range: e.target.value as TicketRange })}
              className={`${selectClass} pl-9`}
            >
              {TICKET_RANGES.map((r) => (
                <option key={r} value={r}>
                  {TICKET_RANGE_LABELS[r]}
                </option>
              ))}
            </select>
            <Icon
              icon="tabler:chevron-down"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
            />
          </label>
        </div>

        <TicketTable
          data={tickets}
          loading={isLoading}
          error={error?.message ?? null}
          onPageChange={(page) => setFilters((f) => ({ ...f, page }))}
          emptyAction={createButton}
          highlightNo={bannerNo}
          slug={slug}
          canEdit={canEdit}
          onQuickChange={(ticket, to) => void quick.change(ticket, to)}
        />
      </section>

      {connectOpen && <ConnectEmailDialog open={connectOpen} onClose={() => setConnectOpen(false)} />}
    </div>
  );
}
