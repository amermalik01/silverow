// app/components/hr/leaves/LeaveManagement.tsx

"use client";

import { useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import { toast } from "sonner";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { DEFAULT_LEAVE_SETTINGS, describePartDay, formatLeaveDays } from "@/lib/hr/leave-days";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { useConfirm } from "@/components/ui/confirm-dialog";
import type { LeaveOptions, LeaveRequest, LeaveSettings, LeaveSummary } from "@/types/hr/leave";

import LeaveBalancesTab from "./LeaveBalancesTab";
import LeaveCalendarTab from "./LeaveCalendarTab";
import { LeaveTrendCard, LeaveUtilisationCard } from "./LeaveDashboard";
import LeaveDecisionDialog, { type LeaveDecision } from "./LeaveDecisionDialog";
import LeaveRequestDialog from "./LeaveRequestDialog";
import LeaveRequestsTab, { type RequestFilters } from "./LeaveRequestsTab";
import { Hint } from "@/components/ui/hint";
import LeaveTypesDialog from "./LeaveTypesDialog";
import WorkingHoursDialog from "./WorkingHoursDialog";
import {
  COLOR_STYLES,
  cardClass,
  fetchData,
  formatLeaveRange,
  initials,
  primaryButtonClass,
  secondaryButtonClass,
  sendJson,
} from "./leaveUi";

type Tab = "requests" | "calendar" | "balances";

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: "requests", label: "Requests", icon: "tabler:list-check" },
  { key: "calendar", label: "Who's off", icon: "tabler:calendar-month" },
  { key: "balances", label: "Balances", icon: "tabler:chart-bar" },
];

function PeopleList({
  title,
  icon,
  rows,
  empty,
  showDates,
  settings,
}: {
  title: string;
  icon: string;
  rows: LeaveRequest[] | undefined;
  empty: string;
  showDates: boolean;
  settings: LeaveSettings;
}) {
  return (
    <section className={`${cardClass} p-4`}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
        <Icon icon={icon} className="text-xl text-emerald-700" />
        {title}
        {rows && rows.length > 0 && (
          <span className="ml-auto rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            {rows.length}
          </span>
        )}
      </h3>

      {!rows ? (
        <div className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : rows.length === 0 ? (
        <p className="py-3 text-center text-xs text-slate-500">{empty}</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2.5">
              <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                {initials(r.employee_name)}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-[#11161D] ${COLOR_STYLES[r.leave_type_color].dot}`}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">{r.employee_name}</div>
                <div className="truncate text-xs text-slate-500">
                  {showDates ? formatLeaveRange(r.start_date, r.end_date, false) : `${r.leave_type_name} · back after ${formatLeaveRange(r.end_date, r.end_date, false)}`}
                  {r.duration_type !== "full" && ` · ${describePartDay(r, settings)?.split(" · ")[0] ?? ""}`}
                  {showDates && r.status === "pending" && " · waiting"}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function LeaveManagement() {
  const { slug } = useParams<{ slug: string }>();
  const { can, isAdmin } = usePermissions();
  const confirm = useConfirm();
  // Links from the HR Dashboard: ?request=1 opens the request form, ?status=pending shows what's waiting.
  const searchParams = useSearchParams();

  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [tab, setTab] = useState<Tab>("requests");
  const [refreshKey, setRefreshKey] = useState(0);
  const [filters, setFilters] = useState<RequestFilters>(() => ({
    status: searchParams.get("status") === "pending" ? "pending" : "",
    employeeId: "",
    typeId: "",
    search: "",
  }));

  const [requestOpen, setRequestOpen] = useState(() => searchParams.get("request") === "1");
  const [editing, setEditing] = useState<LeaveRequest | null>(null);
  const [typesOpen, setTypesOpen] = useState(false);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [decision, setDecision] = useState<{ row: LeaveRequest; action: LeaveDecision } | null>(null);

  const { data: options, mutate: refreshOptions } = useSWR<LeaveOptions>(
    "/api/hr/leaves/options",
    fetchData<LeaveOptions>,
  );

  const { data: summary, isLoading: summaryLoading } = useSWR<LeaveSummary>(
    [`/api/hr/leaves/summary?year=${year}`, refreshKey],
    ([url]: [string, number]) => fetchData<LeaveSummary>(url),
  );

  const query = new URLSearchParams({ from: `${year}-01-01`, to: `${year}-12-31` });
  if (filters.status) query.set("status", filters.status);
  if (filters.employeeId) query.set("employee_id", filters.employeeId);
  if (filters.typeId) query.set("leave_type_id", filters.typeId);
  if (filters.search) query.set("search", filters.search);

  const {
    data: requests,
    isLoading: requestsLoading,
    error: requestsError,
  } = useSWR<LeaveRequest[], Error>(
    [`/api/hr/leaves?${query.toString()}`, refreshKey],
    ([url]: [string, number]) => fetchData<LeaveRequest[]>(url),
    { keepPreviousData: true },
  );

  const refresh = () => setRefreshKey((k) => k + 1);

  const openNew = () => {
    setEditing(null);
    setRequestOpen(true);
  };

  const withdrawRequest = async (row: LeaveRequest) => {
    const yes = await confirm({
      title: `Withdraw ${row.leave_no}?`,
      description: `${row.employee_name}'s request for ${formatLeaveRange(row.start_date, row.end_date)} will be marked as cancelled. It stays in the list for the record.`,
      confirmLabel: "Withdraw request",
      cancelLabel: "Keep it",
      tone: "warning",
      icon: "tabler:arrow-back-up",
    });
    if (!yes) return;

    try {
      await sendJson(`/api/hr/leaves/${row.id}/withdraw`, "POST");
      toast.success("Request withdrawn");
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not withdraw the request");
    }
  };

  const kpis = [
    {
      label: "Waiting for approval",
      value: summary?.pendingCount,
      icon: "tabler:hourglass",
      onClick: () => {
        setTab("requests");
        setFilters({ status: "pending", employeeId: "", typeId: "", search: "" });
      },
      hint: "Click to review",
    },
    {
      label: "Off today",
      value: summary?.offToday.length,
      icon: "tabler:calendar-user",
      onClick: () => setTab("calendar"),
      hint: "See the calendar",
    },
    {
      label: "Coming up (30 days)",
      value: summary?.upcoming.length,
      icon: "tabler:calendar-event",
      onClick: () => setTab("calendar"),
      hint: "Approved and waiting",
    },
    {
      label: `Days taken in ${year}`,
      value: summary ? formatLeaveDays(summary.daysTakenThisYear) : undefined,
      icon: "tabler:circle-check",
      onClick: () => setTab("balances"),
      hint: "See balances",
    },
  ];

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR", href: `/${slug}/hr` }, { label: "Leave Management" }]} />

      {/* HEADER */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:calendar-month" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Leave Management</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Book time off, approve requests and see who&apos;s away.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
            <Hint label="Previous year">
              <button
                type="button"
                onClick={() => setYear((y) => y - 1)}
                disabled={year <= thisYear - 1}
                aria-label="Previous year"
                className="flex h-full w-9 items-center justify-center rounded-l-lg text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800"
              >
                <Icon icon="tabler:chevron-left" />
              </button>
            </Hint>
            <span className="flex min-w-[76px] items-center justify-center gap-1.5 px-1 text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
              <Icon icon="tabler:calendar" className="text-emerald-700" />
              {year}
            </span>
            <Hint label="Next year">
              <button
                type="button"
                onClick={() => setYear((y) => y + 1)}
                disabled={year >= thisYear + 1}
                aria-label="Next year"
                className="flex h-full w-9 items-center justify-center rounded-r-lg text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800"
              >
                <Icon icon="tabler:chevron-right" />
              </button>
            </Hint>
          </div>

          {can("hr_leave.edit") && (
            <>
              <button type="button" onClick={() => setHoursOpen(true)} className={secondaryButtonClass}>
                <Icon icon="tabler:clock-cog" className="text-base" />
                Working hours
              </button>
              <button type="button" onClick={() => setTypesOpen(true)} className={secondaryButtonClass}>
                <Icon icon="tabler:adjustments-horizontal" className="text-base" />
                Leave types
              </button>
            </>
          )}

          {can("hr_leave.create") && (
            <button type="button" onClick={openNew} className={primaryButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              Request leave
            </button>
          )}
        </div>
      </div>

      {/* STAT CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, index) => (
          <KpiCard
            key={k.label}
            tone={KPI_TONE_ORDER[index]}
            icon={k.icon}
            label={k.label}
            value={String(k.value ?? "—")}
            onClick={k.onClick}
            title={k.hint}
            loading={k.value === undefined}
          />
        ))}
      </div>

      {/* CHARTS */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <LeaveTrendCard summary={summary} year={year} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <LeaveUtilisationCard summary={summary} year={year} />
        </div>
      </div>

      {/* MAIN */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} min-w-0 xl:col-span-9`}>
          <div className="flex gap-1 border-b border-slate-200 px-3 pt-2 dark:border-slate-800">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`-mb-px flex items-center gap-1.5 rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                  tab === t.key
                    ? "border-emerald-700 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                }`}
              >
                <Icon icon={t.icon} className="text-lg" />
                {t.label}
                {t.key === "requests" && (summary?.pendingCount ?? 0) > 0 && (
                  <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                    {summary?.pendingCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === "requests" && (
            <LeaveRequestsTab
              rows={requests}
              loading={requestsLoading}
              error={requestsError?.message ?? null}
              filters={filters}
              onFiltersChange={setFilters}
              options={options}
              myEmployeeId={options?.myEmployeeId ?? null}
              canEdit={can("hr_leave.edit")}
              canApprove={can("hr_leave.approve")}
              isAdmin={isAdmin}
              onEdit={(row) => {
                setEditing(row);
                setRequestOpen(true);
              }}
              onWithdraw={(row) => void withdrawRequest(row)}
              onDecide={(row, action) => setDecision({ row, action })}
            />
          )}
          {tab === "calendar" && (
            <LeaveCalendarTab refreshKey={refreshKey} settings={options?.settings ?? DEFAULT_LEAVE_SETTINGS} />
          )}
          {tab === "balances" && (
            <LeaveBalancesTab balances={summary?.balances} loading={summaryLoading} year={year} />
          )}
        </section>

        <aside className="space-y-4 xl:col-span-3">
          <PeopleList
            title="Off today"
            icon="tabler:calendar-plus"
            rows={summary?.offToday}
            empty="Everyone is in today."
            showDates={false}
            settings={options?.settings ?? DEFAULT_LEAVE_SETTINGS}
          />
          <PeopleList
            title="Coming up"
            icon="tabler:calendar-event"
            rows={summary?.upcoming}
            empty="No leave booked in the next 30 days."
            showDates
            settings={options?.settings ?? DEFAULT_LEAVE_SETTINGS}
          />
        </aside>
      </div>

      {requestOpen && (
        <LeaveRequestDialog
          key={editing?.id ?? "new"}
          open={requestOpen}
          onClose={() => setRequestOpen(false)}
          onSaved={refresh}
          options={options}
          balances={summary?.balances ?? []}
          editing={editing}
        />
      )}

      {decision && (
        <LeaveDecisionDialog
          request={decision.row}
          settings={options?.settings ?? DEFAULT_LEAVE_SETTINGS}
          decision={decision.action}
          onClose={() => setDecision(null)}
          onDone={refresh}
        />
      )}

      {typesOpen && (
        <LeaveTypesDialog
          open={typesOpen}
          onClose={() => setTypesOpen(false)}
          onChanged={() => {
            void refreshOptions();
            refresh();
          }}
        />
      )}

      {hoursOpen && options && (
        <WorkingHoursDialog
          open={hoursOpen}
          settings={options.settings}
          onClose={() => setHoursOpen(false)}
          onSaved={() => {
            void refreshOptions();
            refresh();
          }}
        />
      )}
    </div>
  );
}
