// app/components/portal/leave/MyLeave.tsx
// Employee Portal → My Leave: ask for leave and follow my balances and requests. Every login can open it.
// Leave with a yearly allowance (annual) shows what is left; leave taken as needed (sick, compassionate,
// unpaid) only shows how much was taken.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import LeaveRequestDialog from "@/app/components/hr/leaves/LeaveRequestDialog";
import { fetchData, leaveIcon, primaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { WEEKDAYS, formatClock, formatLeaveDays } from "@/lib/hr/leave-days";
import type { LeaveBalance, LeaveOptions, LeaveRequest, LeaveSettings, LeaveSummary } from "@/types/hr/leave";

import { PolicyList, PortalCard } from "../PortalCard";
import PortalPage from "../PortalPage";
import { useMyEmployee } from "../useMyEmployee";
import { useMyRecordActions } from "../useMyRecordActions";
import LeaveCalendar from "./LeaveCalendar";
import LeaveProofDialog from "./LeaveProofDialog";
import LeaveRequestTable from "./LeaveRequestTable";
import NewLeaveRequest from "./NewLeaveRequest";

const amount = (days: number) => String(Math.round(days * 100) / 100);

/** Pages show four stat cards at most. */
const MAX_CARDS = 4;

/** Long names lose the word "Leave" so they fit the card. */
function cardLabel(name: string): string {
  return name.length > 15 ? name.replace(/ leave$/i, "") : name;
}

/** Sick, compassionate and unpaid leave only show days taken, even when a company sets a yearly limit. */
function showsTakenOnly(b: LeaveBalance): boolean {
  return b.remaining === null || /sick|unpaid|compas|compen/i.test(b.leave_type_name);
}

function policyRules(balances: LeaveBalance[], settings: LeaveSettings): string[] {
  const days = WEEKDAYS.filter((d) => settings.working_days.includes(d.value)).map((d) => d.short);
  const limited = balances.filter((b) => b.allowance !== null);
  const asNeeded = balances.filter((b) => b.allowance === null).map((b) => b.leave_type_name);

  return [
    ...limited.map((b) => `${b.leave_type_name}: ${formatLeaveDays(b.allowance ?? 0)} a year.`),
    ...(asNeeded.length ? [`Taken as needed: ${asNeeded.join(", ")}.`] : []),
    `Working days are ${days.join(", ")}, ${formatClock(settings.work_start)} – ${formatClock(settings.work_end)}. Other days aren't counted unless you choose to.`,
    "You can ask for full days, half a day or a few hours.",
    "Every request needs approval. Until then you can change or withdraw it.",
  ];
}

export default function MyLeave() {
  const { linked } = useMyEmployee();
  const thisYear = new Date().getFullYear();

  const [year, setYear] = useState(thisYear);
  const [refreshKey, setRefreshKey] = useState(0);
  const [requestOpen, setRequestOpen] = useState(false);
  const [editing, setEditing] = useState<LeaveRequest | null>(null);
  const [proofFor, setProofFor] = useState<LeaveRequest | null>(null);

  const refresh = () => setRefreshKey((k) => k + 1);
  const { withdrawLeave } = useMyRecordActions(refresh);

  const { data: options, error: optionsError } = useSWR<LeaveOptions, Error>(
    linked ? "/api/me/leaves/options" : null,
    fetchData<LeaveOptions>,
  );
  const { data: summary, error: summaryError } = useSWR<LeaveSummary, Error>(
    linked ? [`/api/me/leaves/summary?year=${year}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<LeaveSummary>(url),
    { keepPreviousData: true },
  );
  const { data: requests, error: requestsError } = useSWR<LeaveRequest[], Error>(
    linked ? [`/api/me/leaves?from=${year}-01-01&to=${year}-12-31`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<LeaveRequest[]>(url),
    { keepPreviousData: true },
  );

  const error = optionsError ?? summaryError ?? requestsError;
  const balances = summary?.balances[0]?.balances ?? [];
  const waiting = summary?.pendingCount ?? 0;

  const openRequest = (request: LeaveRequest | null) => {
    setEditing(request);
    setRequestOpen(true);
  };

  const yearButton =
    "flex h-full w-9 items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:hover:bg-slate-800";

  return (
    <PortalPage
      title="My Leave"
      icon="tabler:calendar"
      description="Request leave and track your balances and approvals."
      actions={
        <>
          <div className="inline-flex h-10 items-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              aria-label="Previous year"
              disabled={year <= thisYear - 5}
              onClick={() => setYear((y) => y - 1)}
              className={yearButton}
            >
              <Icon icon="tabler:chevron-left" />
            </button>
            <span className="px-2 text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">{year}</span>
            <button
              type="button"
              aria-label="Next year"
              disabled={year > thisYear}
              onClick={() => setYear((y) => y + 1)}
              className={yearButton}
            >
              <Icon icon="tabler:chevron-right" />
            </button>
          </div>
          <button type="button" disabled={!options} onClick={() => openRequest(null)} className={primaryButtonClass}>
            <Icon icon="tabler:circle-plus" className="text-lg" />
            Request Leave
          </button>
        </>
      }
    >
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {error.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summary
          ? balances.slice(0, MAX_CARDS).map((b, i) => (
              <KpiCard
                key={b.leave_type_id}
                tone={KPI_TONE_ORDER[i]}
                icon={leaveIcon(b.leave_type_name)}
                label={cardLabel(b.leave_type_name)}
                value={amount(showsTakenOnly(b) ? b.taken : Math.max(b.remaining ?? 0, 0))}
                sub={
                  showsTakenOnly(b)
                    ? `${b.taken === 1 ? "day" : "days"} taken`
                    : `of ${amount(b.allowance ?? 0)} left`
                }
                aside={b.pending > 0 ? { text: `${amount(b.pending)} pending`, tone: "warn" } : undefined}
                title={`${b.leave_type_name} in ${year}: ${formatLeaveDays(b.taken)} taken`}
              />
            ))
          : KPI_TONE_ORDER.map((tone) => (
              <KpiCard key={tone} tone={tone} icon="tabler:calendar" label="Leave" value="" loading />
            ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          {options && (
            <NewLeaveRequest
              options={options}
              balances={balances}
              balanceYear={year}
              onSent={refresh}
              onMoreOptions={() => openRequest(null)}
            />
          )}
          <PortalCard
            icon="tabler:list"
            title={`My Leave Requests · ${year}`}
            actions={
              waiting > 0 && (
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900">
                  {waiting} pending
                </span>
              )
            }
          >
            {!requests || !options ? (
              <div className="h-64 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ) : requests.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">You have no leave requests in {year}.</p>
            ) : (
              <LeaveRequestTable
                requests={requests}
                settings={options.settings}
                onEdit={openRequest}
                onWithdraw={(r) => void withdrawLeave(r)}
                onOpenProof={setProofFor}
              />
            )}
          </PortalCard>
        </div>

        {options && (
          <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-1">
            <LeaveCalendar settings={options.settings} refreshKey={refreshKey} />
            {summary && (
              <PortalCard icon="tabler:shield" title="Leave Policy">
                <PolicyList rules={policyRules(balances, options.settings)} />
              </PortalCard>
            )}
          </div>
        )}
      </div>

      {requestOpen && options && (
        <LeaveRequestDialog
          key={editing?.id ?? "new"}
          open
          apiBase="/api/me/leaves"
          options={options}
          balances={summary?.balances ?? []}
          editing={editing}
          onClose={() => setRequestOpen(false)}
          onSaved={refresh}
        />
      )}
      {proofFor && <LeaveProofDialog request={proofFor} onClose={() => setProofFor(null)} />}
    </PortalPage>
  );
}
