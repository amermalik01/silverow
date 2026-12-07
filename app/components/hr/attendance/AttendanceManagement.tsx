// app/components/hr/attendance/AttendanceManagement.tsx

"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";
import { toast } from "sonner";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { Hint } from "@/components/ui/hint";
import { formatClock } from "@/lib/hr/leave-days";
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

import { cardClass, fetchData, primaryButtonClass, secondaryButtonClass, sendJson } from "../leaves/leaveUi";
import AttendanceDayTab from "./AttendanceDayTab";
import AttendanceDialog from "./AttendanceDialog";
import AttendanceMonthTab from "./AttendanceMonthTab";
import AttendanceRequestsTab from "./AttendanceRequestsTab";
import AttendanceSettingsDialog from "./AttendanceSettingsDialog";
import MyDayCard from "./MyDayCard";
import { STATE_STYLES, dayState, duration, shiftDate, shiftMonth } from "./attendanceUi";

type Tab = "day" | "month" | "requests";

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

const stepButton =
  "flex h-full w-9 items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800";

export default function AttendanceManagement() {
  const { slug } = useParams<{ slug: string }>();
  const { can, isAdmin } = usePermissions();

  const [tab, setTab] = useState<Tab>("day");
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clocking, setClocking] = useState(false);

  const { data: options, mutate: refreshOptions } = useSWR<AttendanceOptions>(
    ["/api/hr/attendance/options", refreshKey],
    ([url]: [string, number]) => fetchData<AttendanceOptions>(url),
  );

  const today = options?.today ?? format(new Date(), "yyyy-MM-dd");
  const date = pickedDate ?? today;
  const month = pickedMonth ?? date.slice(0, 7);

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
    options && tab === "month" ? [`/api/hr/attendance/month?month=${month}`, refreshKey] : null,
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

  const clock = async (action: "in" | "out") => {
    setClocking(true);
    try {
      const record = await sendJson<AttendanceRecord>("/api/hr/attendance/clock", "POST", { action });
      toast.success(
        action === "in"
          ? `Checked in at ${formatClock(record.check_in ?? "00:00")}`
          : `Checked out at ${formatClock(record.check_out ?? "00:00")} · worked ${duration(record.worked_minutes)}`,
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record your time");
    } finally {
      setClocking(false);
    }
  };

  /* KPI counts for the day on screen */
  const states = (day?.rows ?? []).map((r) => dayState(r.record, r.leave, day?.is_working_day ?? true, date, today));
  const count = (...match: string[]) => (day ? states.filter((s) => match.includes(s)).length : undefined);
  const kpis = [
    { label: "In", value: count("present", "late", "half_day"), icon: "tabler:user-check", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40" },
    { label: "Late", value: count("late"), icon: "tabler:clock-exclamation", tone: "bg-amber-50 text-amber-600 dark:bg-amber-950/40" },
    { label: "Absent", value: count("absent"), icon: "tabler:user-x", tone: "bg-rose-50 text-rose-600 dark:bg-rose-950/40" },
    { label: "On leave / holiday", value: count("leave", "on_leave", "holiday"), icon: "tabler:beach", tone: "bg-sky-50 text-sky-600 dark:bg-sky-950/40" },
    { label: "Not marked yet", value: count("unmarked"), icon: "tabler:help-circle", tone: "bg-slate-100 text-slate-600 dark:bg-slate-800" },
  ];

  const monthStart = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const monthEnd = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;

  const showMyDay = Boolean(options?.me && options.settings.allow_self_check_in);

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR", href: `/${slug}/hr` }, { label: "Attendance" }]} />

      {/* HEADER */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Attendance</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Who came in, who&apos;s late, and how many hours everyone worked.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(can("hr_attendance.create") || can("hr_attendance.edit")) && <UndoRedoButtons history={history} />}
          {can("hr_attendance.edit") && options && (
            <button type="button" onClick={() => setSettingsOpen(true)} className={secondaryButtonClass}>
              <Icon icon="tabler:settings" className="text-base" />
              Settings
            </button>
          )}
          {can("hr_attendance.export") && (
            <Hint label={`Download ${format(parseISO(monthStart), "MMMM yyyy")} as a spreadsheet`}>
              <a href={`/api/hr/attendance/export?from=${monthStart}&to=${monthEnd}`} className={secondaryButtonClass}>
                <Icon icon="tabler:file-spreadsheet" className="text-base" />
                Export
              </a>
            </Hint>
          )}
          {can("hr_attendance.create") && options && (
            <button
              type="button"
              onClick={() => setDialog({ record: null, preset: null })}
              className={primaryButtonClass}
            >
              <Icon icon="tabler:plus" className="text-base" />
              Mark attendance
            </button>
          )}
        </div>
      </div>

      {showMyDay && options?.me && (
        <MyDayCard me={options.me} options={options} onClock={(a) => void clock(a)} clocking={clocking} />
      )}

      {/* KPI CARDS */}
      <div className="-mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <Icon icon="tabler:calendar-stats" className="text-sm text-emerald-700" />
        {date === today ? "Today" : format(parseISO(date), "EEEE d MMMM")} at a glance
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className={`${cardClass} flex items-center gap-3 p-4`}>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${k.tone}`}>
              <Icon icon={k.icon} className="text-2xl" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-slate-500 dark:text-slate-400">{k.label}</span>
              <span className="block text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {k.value === undefined ? (
                  <span className="inline-block h-6 w-10 animate-pulse rounded bg-slate-100 align-middle dark:bg-slate-800" />
                ) : (
                  k.value
                )}
              </span>
            </span>
          </div>
        ))}
      </div>

      {/* MAIN */}
      <section className={`${cardClass} min-w-0`}>
        <div className="flex flex-col gap-2 border-b border-slate-100 px-4 pt-3 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
          <div className="flex gap-1">
            {(
              [
                { key: "day", label: "Daily register", icon: "tabler:list-check" },
                { key: "month", label: "Monthly sheet", icon: "tabler:calendar-month" },
                { key: "requests", label: "Change requests", icon: "tabler:clock-edit" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setTab(t.key);
                  if (t.key === "month") setPickedMonth(date.slice(0, 7));
                }}
                className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 pb-2.5 text-sm font-semibold transition ${
                  tab === t.key
                    ? "border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <Icon icon={t.icon} className="text-lg" />
                {t.label}
                {t.key === "requests" && waitingRequests > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                    {waitingRequests}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className={`flex items-center gap-2 pb-2.5 ${tab === "requests" ? "hidden" : ""}`}>
            {tab === "day" && date !== today && (
              <button
                type="button"
                onClick={() => setPickedDate(null)}
                className="h-9 rounded-lg px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
              >
                Back to today
              </button>
            )}
            <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
              <Hint label={tab === "day" ? "Previous day" : "Previous month"}>
                <button
                  type="button"
                  aria-label="Previous"
                  onClick={() => (tab === "day" ? setPickedDate(shiftDate(date, -1)) : setPickedMonth(shiftMonth(month, -1)))}
                  className={stepButton}
                >
                  <Icon icon="tabler:chevron-left" />
                </button>
              </Hint>
              <span className="flex min-w-[170px] items-center justify-center gap-1.5 px-2 text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                <Icon icon="tabler:calendar" className="text-emerald-700" />
                {tab === "day"
                  ? date === today
                    ? `Today · ${format(parseISO(date), "EEE d MMM")}`
                    : format(parseISO(date), "EEE d MMM yyyy")
                  : format(parseISO(`${month}-01`), "MMMM yyyy")}
              </span>
              <Hint label={tab === "day" ? "Next day" : "Next month"}>
                <button
                  type="button"
                  aria-label="Next"
                  onClick={() => (tab === "day" ? setPickedDate(shiftDate(date, 1)) : setPickedMonth(shiftMonth(month, 1)))}
                  className={stepButton}
                >
                  <Icon icon="tabler:chevron-right" />
                </button>
              </Hint>
            </div>
          </div>
        </div>

        {tab === "day" && day && !day.is_working_day && (
          <div className="mx-4 mt-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            <Icon icon="tabler:moon" className="shrink-0 text-lg" />
            {format(parseISO(date), "EEEE")} is a day off. Only mark people who came in.
          </div>
        )}
        {tab === "day" && date > today && (
          <div className="mx-4 mt-4 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
            <Icon icon="tabler:calendar-time" className="shrink-0 text-lg" />
            This day hasn&apos;t happened yet. You can plan leave or a holiday for it.
          </div>
        )}

        {tab === "requests" ? (
          <AttendanceRequestsTab
            rows={changeRequests}
            loading={requestsLoading}
            error={requestsError?.message ?? null}
            canApprove={can("hr_attendance.approve")}
            myEmployeeId={options?.myEmployeeId ?? null}
            isAdmin={isAdmin}
            onDecided={refresh}
          />
        ) : tab === "day" ? (
          <AttendanceDayTab
            key={date}
            day={day}
            loading={dayLoading}
            error={dayError?.message ?? null}
            today={today}
            canCreate={can("hr_attendance.create")}
            canEdit={can("hr_attendance.edit")}
            busy={busy}
            onMark={(row, status) =>
              setDialog({
                record: null,
                preset: { employeeId: row.id, date, status: status ?? (row.leave?.duration_type === "full" ? "leave" : undefined), leave: row.leave },
              })
            }
            onQuick={quickMark}
            onEdit={(record) => setDialog({ record, preset: null })}
          />
        ) : (
          <AttendanceMonthTab
            data={monthData}
            loading={monthLoading}
            error={monthError?.message ?? null}
            today={today}
            workHours={options?.workHours ?? { work_start: "09:00", work_end: "17:00", working_days: [1, 2, 3, 4, 5] }}
            onOpenDay={(d) => {
              setPickedDate(d);
              setTab("day");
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

      {settingsOpen && options && (
        <AttendanceSettingsDialog
          settings={options.settings}
          workHours={options.workHours}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            void refreshOptions();
            refresh();
          }}
        />
      )}
    </div>
  );
}
