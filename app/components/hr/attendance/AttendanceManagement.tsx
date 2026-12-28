// app/components/hr/attendance/AttendanceManagement.tsx

"use client";

import { useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";
import { toast } from "sonner";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { MonthSwitcher } from "@/app/components/shared/MonthSwitcher";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { useUndoRedo } from "@/lib/hooks/useUndoRedo";
import { UndoRedoButtons } from "@/components/ui/undo-redo";
import type {
  AttendanceBulkResult,
  AttendanceChangeRequest,
  AttendanceDay,
  AttendanceDayRow,
  AttendanceMonth,
  AttendanceOptions,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceVersion,
} from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { cardClass, fetchData, primaryButtonClass, secondaryButtonClass, sendJson } from "../leaves/leaveUi";
import AttendanceDailySummaryTab from "./AttendanceDailySummaryTab";
import AttendanceDialog from "./AttendanceDialog";
import { NO_FILTERS, type AttendanceFilterValues, type StatusFilter } from "./AttendanceFilters";
import AttendanceMonthTab from "./AttendanceMonthTab";
import AttendanceRecordsTab from "./AttendanceRecordsTab";
import AttendanceRequestsTab from "./AttendanceRequestsTab";
import AttendanceSettingsTab from "./AttendanceSettingsTab";
import { STATE_STYLES, dayState, daysOfMonth, tallyStates } from "./attendanceUi";

type Tab = "records" | "daily" | "monthly" | "corrections" | "settings";

const DEFAULT_HOURS: LeaveSettings = { work_start: "09:00", work_end: "17:00", working_days: [1, 2, 3, 4, 5] };

type Snapshot = Pick<AttendanceRecord, "status" | "check_in" | "check_out" | "break_minutes"> & { remarks: string };

function snapshot(r: AttendanceRecord): Snapshot {
  return {
    status: r.status,
    check_in: r.check_in,
    check_out: r.check_out,
    break_minutes: r.break_minutes,
    remarks: r.remarks ?? "",
  };
}

type DialogState =
  | { record: AttendanceRecord; preset: null }
  | { record: null; preset: { employeeId: string; date: string; status?: AttendanceStatus; leave?: AttendanceDayRow["leave"] } | null };

export default function AttendanceManagement() {
  const { slug } = useParams<{ slug: string }>();
  const { can, isAdmin } = usePermissions();

  // The HR Dashboard links here with ?month=yyyy-MM to open that month.
  const linkedMonth = useSearchParams().get("month");
  const startMonth = linkedMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(linkedMonth) ? linkedMonth : null;

  const [tab, setTab] = useState<Tab>(startMonth ? "monthly" : "records");
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [filters, setFilters] = useState<AttendanceFilterValues>(NO_FILTERS);
  const [busy, setBusy] = useState(false);

  const { data: options, mutate: refreshOptions } = useSWR<AttendanceOptions>(
    ["/api/hr/attendance/options", refreshKey],
    ([url]: [string, number]) => fetchData<AttendanceOptions>(url),
  );

  const today = options?.today ?? format(new Date(), "yyyy-MM-dd");

  /** The day a month opens on: today, else its last day, or its first when it's still to come. */
  const openingDay = (m: string) => (m === today.slice(0, 7) ? today : m > today ? `${m}-01` : daysOfMonth(m).at(-1) ?? today);

  const date = pickedDate ?? (startMonth ? openingDay(startMonth) : today);
  const month = date.slice(0, 7);

  const {
    data: day,
    isLoading: dayLoading,
    error: dayError,
  } = useSWR<AttendanceDay, Error>(
    options ? [`/api/hr/attendance/day?date=${date}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<AttendanceDay>(url),
    { keepPreviousData: true },
  );

  const {
    data: monthData,
    isLoading: monthLoading,
    error: monthError,
  } = useSWR<AttendanceMonth, Error>(
    options && (tab === "daily" || tab === "monthly") ? [`/api/hr/attendance/month?month=${month}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<AttendanceMonth>(url),
    { keepPreviousData: true },
  );

  const {
    data: changeRequests,
    isLoading: requestsLoading,
    error: requestsError,
  } = useSWR<AttendanceChangeRequest[], Error>(
    ["/api/hr/attendance/requests", refreshKey],
    ([url]: [string, number]) => fetchData<AttendanceChangeRequest[]>(url),
    { keepPreviousData: true },
  );
  const waitingRequests = changeRequests?.filter((r) => r.status === "pending").length ?? 0;

  const refresh = () => setRefreshKey((k) => k + 1);

  const history = useUndoRedo({
    onDone: (action, direction) => {
      toast.success(`${direction === "undo" ? "Undone" : "Redone"}: ${action.label}`);
      refresh();
    },
    onError: (err) => {
      toast.error(err.message);
      refresh();
    },
  });

  /**
   * Records an action so it can be undone and redone. Each step sends the
   * records' latest versions, so an old step never overwrites a newer change.
   */
  const track = (label: string, steps: { id: string; version: string; before: Snapshot | null; after: Snapshot | null }[]) => {
    const versions = new Map(steps.map((s) => [s.id, s.version]));

    const apply = async (direction: "undo" | "redo") => {
      const changes = steps.map((s) => {
        const target = direction === "undo" ? s.before : s.after;
        const version = versions.get(s.id) ?? s.version;
        if (target) return { action: "set" as const, id: s.id, version, state: target };
        // No "before" means it was newly marked: undo takes it away, redo brings it back.
        return { action: direction === "undo" ? ("void" as const) : ("revive" as const), id: s.id, version };
      });
      const result = await sendJson<AttendanceVersion[]>("/api/hr/attendance/restore", "POST", { changes });
      for (const v of result) versions.set(v.id, v.version);
    };

    const action = { label, undo: () => apply("undo"), redo: () => apply("redo") };
    history.push(action);
    return action;
  };

  const undoToast = (message: string, description?: string) =>
    toast.success(message, {
      description,
      action: { label: "Undo", onClick: () => void history.undo() },
    });

  const nameOf = (id: string) => day?.rows.find((r) => r.id === id)?.name ?? "1 person";

  const quickMark = async (employeeIds: string[], status: AttendanceStatus): Promise<boolean> => {
    setBusy(true);
    try {
      const result = await sendJson<AttendanceBulkResult>("/api/hr/attendance/bulk", "POST", {
        attendance_date: date,
        employee_ids: employeeIds,
        status,
      });
      const what = STATE_STYLES[status].label.toLowerCase();
      const who =
        result.created === 1 && employeeIds.length === 1
          ? nameOf(employeeIds[0])
          : `${result.created} ${result.created === 1 ? "person" : "people"}`;
      const label = `Marked ${who} as ${what}`;

      if (result.records.length) {
        track(
          label,
          result.records.map((r) => ({ id: r.id, version: r.version, before: null, after: null })),
        );
      }

      undoToast(
        label,
        result.skipped ? `${result.skipped} already had attendance and were left as they were.` : undefined,
      );
      refresh();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark attendance");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saved = (record: AttendanceRecord, before: AttendanceRecord | null) => {
    const label = before
      ? `Changed ${record.employee_name}'s attendance`
      : `Marked ${record.employee_name} as ${STATE_STYLES[record.status].label.toLowerCase()}`;

    track(label, [
      {
        id: record.id,
        version: record.version,
        before: before ? snapshot(before) : null,
        after: before ? snapshot(record) : null,
      },
    ]);
    undoToast(label);
    refresh();
  };

  /* Figures for the day on screen */
  const shownDay = day?.date === date ? day : undefined;
  const tally = shownDay
    ? tallyStates(shownDay.rows.map((r) => dayState(r.record, r.leave, shownDay.is_working_day, date, today)))
    : undefined;
  const dayName = date === today ? "today" : `on ${format(parseISO(date), "d MMM yyyy")}`;

  const show = (status: StatusFilter) => {
    setFilters({ ...NO_FILTERS, status });
    setTab("records");
  };

  const kpis: { label: string; value: string | undefined; icon: string; aside?: { text: string; tone?: "warn" }; hint: string; status: StatusFilter }[] = [
    {
      label: "Total Employees",
      value: shownDay && String(shownDay.rows.length),
      icon: "heroicons:user-group",
      hint: "Show everyone",
      status: "",
    },
    {
      label: "Present",
      value: tally && String(tally.in),
      icon: "tabler:circle-check",
      aside: tally?.late ? { text: `${tally.late} late`, tone: "warn" } : undefined,
      hint: `Show who was in ${dayName}`,
      status: "in",
    },
    { label: "On Leave", value: tally && String(tally.leave), icon: "tabler:clock", hint: `Show who is on leave ${dayName}`, status: "leave" },
    { label: "Absent", value: tally && String(tally.absent), icon: "tabler:circle-x", hint: `Show who was absent ${dayName}`, status: "absent" },
  ];

  const canExport = can("hr_attendance.export");
  const monthName = format(parseISO(`${month}-01`), "MMMM yyyy");
  const exports = [
    { label: monthName, from: `${month}-01`, to: daysOfMonth(month).at(-1) ?? date },
    { label: date === today ? "Today only" : `${format(parseISO(date), "d MMM yyyy")} only`, from: date, to: date },
  ];

  const tabs: { key: Tab; label: string; badge?: number }[] = [
    { key: "records", label: "Attendance Records" },
    { key: "daily", label: "Daily Summary" },
    { key: "monthly", label: "Monthly Summary" },
    { key: "corrections", label: "Corrections", badge: waitingRequests },
    ...(can("hr_attendance.edit") ? [{ key: "settings" as const, label: "Settings" }] : []),
  ];

  const openDay = (d: string) => {
    setPickedDate(d);
    setTab("records");
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR", href: `/${slug}/hr` }, { label: "Attendance" }]} />

      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:calendar-month" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Attendance</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Manage employee attendance, working hours and attendance corrections.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {date !== today && (
            <button
              type="button"
              onClick={() => setPickedDate(today)}
              className="h-10 rounded-lg px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
            >
              Back to today
            </button>
          )}
          <MonthSwitcher month={month} onChange={(m) => setPickedDate(openingDay(m))} className="h-10 min-w-[190px]" />
          {(can("hr_attendance.create") || can("hr_attendance.edit")) && <UndoRedoButtons history={history} />}
          {can("hr_attendance.create") && options && (
            <button type="button" onClick={() => setDialog({ record: null, preset: null })} className={primaryButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              Add Attendance
            </button>
          )}
          {canExport && (
            <DropdownMenu>
              <DropdownMenuTrigger className={secondaryButtonClass}>
                <Icon icon="tabler:download" className="text-base" />
                Export
                <Icon icon="tabler:chevron-down" className="text-base" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {exports.map((x) => (
                  <DropdownMenuItem key={x.label} asChild>
                    <a href={`/api/hr/attendance/export?from=${x.from}&to=${x.to}`}>
                      <Icon icon="tabler:file-spreadsheet" className="text-base text-emerald-700" />
                      {x.label}
                    </a>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* STAT CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, index) => (
          <KpiCard
            key={k.label}
            tone={KPI_TONE_ORDER[index % KPI_TONE_ORDER.length]}
            icon={k.icon}
            label={k.label}
            value={k.value ?? "—"}
            aside={k.aside}
            title={k.hint}
            onClick={() => show(k.status)}
            loading={k.value === undefined && !dayError}
          />
        ))}
      </div>

      {/* TABS */}
      <section className={`${cardClass} min-w-0`}>
        <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 px-2 dark:border-slate-800">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-current={tab === t.key ? "page" : undefined}
              onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-4 py-3 text-sm font-semibold transition ${
                tab === t.key
                  ? "border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              {t.label}
              {Boolean(t.badge) && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{t.badge}</span>
              )}
            </button>
          ))}
        </div>

        {tab === "records" && (
          <AttendanceRecordsTab
            key={date}
            day={day}
            date={date}
            today={today}
            loading={dayLoading || !options}
            error={dayError?.message ?? null}
            filters={filters}
            canCreate={can("hr_attendance.create")}
            canEdit={can("hr_attendance.edit")}
            busy={busy}
            onFilter={setFilters}
            onDate={setPickedDate}
            onMark={(row, status) =>
              setDialog({
                record: null,
                preset: { employeeId: row.id, date, status: status ?? (row.leave?.duration_type === "full" ? "leave" : undefined), leave: row.leave },
              })
            }
            onQuick={quickMark}
            onEdit={(record) => setDialog({ record, preset: null })}
          />
        )}
        {tab === "daily" && (
          <AttendanceDailySummaryTab
            data={monthData}
            month={month}
            error={monthError?.message ?? null}
            today={today}
            workHours={options?.workHours ?? DEFAULT_HOURS}
            onOpenDay={openDay}
          />
        )}
        {tab === "monthly" && (
          <AttendanceMonthTab
            data={monthData}
            loading={monthLoading}
            error={monthError?.message ?? null}
            today={today}
            workHours={options?.workHours ?? DEFAULT_HOURS}
            onOpenDay={openDay}
          />
        )}
        {tab === "corrections" && (
          <AttendanceRequestsTab
            rows={changeRequests}
            loading={requestsLoading}
            error={requestsError?.message ?? null}
            canApprove={can("hr_attendance.approve")}
            myEmployeeId={options?.myEmployeeId ?? null}
            isAdmin={isAdmin}
            onDecided={refresh}
          />
        )}
        {tab === "settings" && options && (
          <AttendanceSettingsTab
            settings={options.settings}
            workHours={options.workHours}
            network={options.network}
            onSaved={() => {
              void refreshOptions();
              refresh();
            }}
          />
        )}
      </section>

      {dialog && options && (
        <AttendanceDialog
          options={options}
          employees={day?.rows ?? []}
          record={dialog.record}
          preset={dialog.preset}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}
