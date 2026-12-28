// app/components/portal/attendance/MyAttendance.tsx
// Employee Portal → My Attendance: clock in and out, and see my own records. Every login can open it.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { attendanceRate, duration, monthDays, shiftDate, type DayState } from "@/app/components/hr/attendance/attendanceUi";
import { fetchData } from "@/app/components/hr/leaves/leaveUi";
import MyDayDialog from "@/app/components/profile/MyDayDialog";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { WEEKDAYS, formatClock, minutesToTime, timeToMinutes } from "@/lib/hr/leave-days";
import type { AttendanceChangeRequest, AttendanceOptions, AttendanceRecord, MyAttendance as MyAttendanceData } from "@/types/hr/attendance";

import { PolicyList, PortalCard } from "../PortalCard";
import { CalendarHeader } from "../PortalCalendar";
import PortalPage from "../PortalPage";
import { useMyEmployee } from "../useMyEmployee";
import { useMyRecordActions } from "../useMyRecordActions";
import ChangeRequestList from "./ChangeRequestList";
import ClockCard from "./ClockCard";
import MonthGrid from "./MonthGrid";
import RecentAttendance from "./RecentAttendance";

/** The company's own attendance settings, in words. */
function policyRules({ workHours, settings, network }: AttendanceOptions): string[] {
  const days = WEEKDAYS.filter((d) => workHours.working_days.includes(d.value)).map((d) => d.short);
  const lateAfter = formatClock(minutesToTime(timeToMinutes(workHours.work_start) + settings.late_after_minutes));

  return [
    `Work hours are ${formatClock(workHours.work_start)} – ${formatClock(workHours.work_end)}, ${days.join(", ")}.`,
    `Clocking in after ${lateAfter} counts as late.`,
    ...(network.status === "open" ? [] : ["You can clock in and out only from an approved network."]),
    "Your IP address is saved when you clock in and out, and HR can see it.",
    "Forgot to clock in or out? Open that day and ask HR to fix it.",
  ];
}

export default function MyAttendance() {
  const { linked } = useMyEmployee();
  const [refreshKey, setRefreshKey] = useState(0);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [dayOpen, setDayOpen] = useState<string | null>(null);

  const refresh = () => setRefreshKey((k) => k + 1);
  const { clock, clocking, withdrawChange } = useMyRecordActions(refresh);

  const { data, error } = useSWR<MyAttendanceData, Error>(
    linked ? [`/api/me/attendance${pickedMonth ? `?month=${pickedMonth}` : ""}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<MyAttendanceData>(url),
    { keepPreviousData: true },
  );
  const options = data?.options;
  const today = options?.today;

  const { data: recent } = useSWR<AttendanceRecord[], Error>(
    today ? [`/api/me/attendance/history?from=${shiftDate(today, -90)}&to=${today}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<AttendanceRecord[]>(url),
    { keepPreviousData: true },
  );
  const { data: requests } = useSWR<AttendanceChangeRequest[], Error>(
    linked ? ["/api/me/attendance/requests", refreshKey] : null,
    ([url]: [string, number]) => fetchData<AttendanceChangeRequest[]>(url),
    { keepPreviousData: true },
  );

  /* The month on the calendar, also counted in the cards */
  const monthKey = data?.month.month ?? "";
  const days = data ? monthDays(data.month, data.options.workHours, data.options.today) : [];
  const count = (...states: DayState[]) => days.filter((d) => states.includes(d.state)).length;
  const present = count("present", "late");
  const halfDays = count("half_day");
  const absent = count("absent");
  const late = days.filter((d) => (d.cell?.late_minutes ?? 0) > 0).length;
  const rate = attendanceRate(present, halfDays, absent);
  const worked = days.reduce((sum, d) => sum + (d.cell?.worked_minutes ?? 0), 0);
  const overtime = days.reduce((sum, d) => sum + (d.cell?.overtime_minutes ?? 0), 0);
  const monthName = monthKey ? format(parseISO(`${monthKey}-01`), "MMMM") : "";

  const stats: { icon: string; label: string; value: string; sub?: string; aside?: { text: string; tone?: "neutral" | "warn" } }[] = [
    { icon: "tabler:calendar", label: "Attendance", value: rate === null ? "—" : `${rate}%`, aside: { text: monthName } },
    {
      icon: "tabler:circle-check",
      label: "Present Days",
      value: String(present + halfDays),
      aside: late ? { text: `${late} late`, tone: "warn" } : undefined,
    },
    {
      icon: "tabler:clock",
      label: "Hours Worked",
      value: `${Math.floor(worked / 60)}h ${worked % 60}m`,
      aside: overtime ? { text: `${duration(overtime)} overtime` } : undefined,
    },
    { icon: "tabler:coffee", label: "Absent Days", value: String(absent) },
  ];

  return (
    <PortalPage
      title="My Attendance"
      icon="tabler:clock"
      description="Clock in, clock out and view your attendance records."
    >
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {error.message}
        </div>
      )}

      {options?.me ? (
        <ClockCard key={options.now} me={options.me} options={options} onClock={(a) => void clock(a)} clocking={clocking} />
      ) : (
        !error && <div className="h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s, i) => (
          <KpiCard
            key={s.label}
            tone={KPI_TONE_ORDER[i]}
            icon={s.icon}
            label={s.label}
            value={s.value}
            aside={s.aside}
            title={`${s.label} in ${monthName}`}
            loading={!data}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)]">
        <PortalCard icon="tabler:calendar-event" title="Attendance Calendar">
          {data ? (
            <>
              <CalendarHeader month={monthKey} max={today?.slice(0, 7)} onChange={setPickedMonth} />
              <MonthGrid
                days={days}
                today={data.options.today}
                pendingDates={(requests ?? []).filter((q) => q.status === "pending").map((q) => q.attendance_date)}
                onPick={setDayOpen}
              />
              <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500">
                <Icon icon="tabler:hand-click" className="mt-0.5 shrink-0 text-sm text-emerald-700" />
                Click a day to see it in full, or to ask HR to fix it.
              </p>
            </>
          ) : (
            <div className="h-72 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          )}
        </PortalCard>

        <RecentAttendance records={recent} onOpenDay={setDayOpen} />

        {options && (
          <PortalCard icon="tabler:file-text" title="Attendance Policy" className="lg:col-span-2 xl:col-span-1">
            <PolicyList rules={policyRules(options)} />
          </PortalCard>
        )}
      </div>

      {requests && requests.length > 0 && (
        <PortalCard icon="tabler:clock-edit" title="My Change Requests">
          <ChangeRequestList requests={requests} onOpenDay={setDayOpen} onWithdraw={(q) => void withdrawChange(q)} />
        </PortalCard>
      )}

      {dayOpen && <MyDayDialog key={dayOpen} date={dayOpen} onClose={() => setDayOpen(null)} onRequested={refresh} />}
    </PortalPage>
  );
}
