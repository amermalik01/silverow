// app/components/profile/MyProfile.tsx
// My Profile: everyone signed in sees their own details (read-only), checks in and out, and asks for leave.
// No role permission is needed. Company admins also get shortcuts to the HR screens.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";
import { toast } from "sonner";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import ChangePasswordCard from "@/app/components/profile/ChangePasswordCard";
import MyDayDialog, { describeRequest } from "@/app/components/profile/MyDayDialog";
import TwoFactorCard from "@/app/components/profile/TwoFactorCard";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import MyDayCard from "@/app/components/hr/attendance/MyDayCard";
import { STATE_STYLES, dayState, duration, shiftMonth } from "@/app/components/hr/attendance/attendanceUi";
import LeaveRequestDialog from "@/app/components/hr/leaves/LeaveRequestDialog";
import {
  COLOR_STYLES,
  STATUS_STYLES,
  cardClass,
  fetchData,
  formatLeaveRange,
  initials,
  leaveDetail,
  primaryButtonClass,
  sendJson,
} from "@/app/components/hr/leaves/leaveUi";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_LEAVE_SETTINGS, formatClock, formatLeaveDays, isWorkingDay } from "@/lib/hr/leave-days";
import type {
  AttendanceChangeRequest,
  AttendanceMonth,
  AttendanceOptions,
  AttendanceRecord,
} from "@/types/hr/attendance";
import type { LeaveOptions, LeaveRequest, LeaveSummary } from "@/types/hr/leave";
import type { MyProfile as MyProfileData } from "@/types/profile";

type MyAttendance = { options: AttendanceOptions; month: AttendanceMonth };

function Detail({ icon, label, value }: { icon: string; label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon icon={icon} className="mt-0.5 shrink-0 text-lg text-emerald-700" />
      <div className="min-w-0">
        <div className="text-[11px] font-medium tracking-wide text-slate-500">{label}</div>
        <div className="truncate text-sm text-slate-900 dark:text-slate-100">{value || "—"}</div>
      </div>
    </div>
  );
}

function SectionTitle({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <Icon icon={icon} className="text-xl text-emerald-700" />
      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}

const ADMIN_LINKS = [
  { href: "hr/employees", label: "Employees", icon: "tabler:users" },
  { href: "hr/attendance", label: "Attendance", icon: "tabler:fingerprint" },
  { href: "hr/leaves", label: "Leaves", icon: "tabler:beach" },
  { href: "setup/system/roles", label: "Roles & access", icon: "tabler:shield-lock" },
];

export default function MyProfile() {
  const { slug } = useParams<{ slug: string }>();
  const confirm = useConfirm();
  const year = new Date().getFullYear();

  const [refreshKey, setRefreshKey] = useState(0);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [clocking, setClocking] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [editing, setEditing] = useState<LeaveRequest | null>(null);
  const [proofFor, setProofFor] = useState<LeaveRequest | null>(null);
  const [dayOpen, setDayOpen] = useState<string | null>(null);

  const refresh = () => setRefreshKey((k) => k + 1);

  const { data: profile, error: profileError } = useSWR<MyProfileData, Error>("/api/me", fetchData<MyProfileData>);
  const hasEmployee = Boolean(profile?.employee);

  const { data: attendance } = useSWR<MyAttendance>(
    hasEmployee ? [`/api/me/attendance${pickedMonth ? `?month=${pickedMonth}` : ""}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<MyAttendance>(url),
    { keepPreviousData: true },
  );

  const { data: leaveOptions } = useSWR<LeaveOptions>(
    hasEmployee ? "/api/me/leaves/options" : null,
    fetchData<LeaveOptions>,
  );

  const { data: summary } = useSWR<LeaveSummary>(
    hasEmployee ? [`/api/me/leaves/summary?year=${year}`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<LeaveSummary>(url),
  );

  const { data: myRequests } = useSWR<AttendanceChangeRequest[]>(
    hasEmployee ? ["/api/me/attendance/requests", refreshKey] : null,
    ([url]: [string, number]) => fetchData<AttendanceChangeRequest[]>(url),
  );

  const { data: requests } = useSWR<LeaveRequest[]>(
    hasEmployee ? [`/api/me/leaves?from=${year}-01-01&to=${year}-12-31`, refreshKey] : null,
    ([url]: [string, number]) => fetchData<LeaveRequest[]>(url),
  );

  const settings = leaveOptions?.settings ?? DEFAULT_LEAVE_SETTINGS;
  const balances = summary?.balances[0]?.balances ?? [];

  const clock = async (action: "in" | "out") => {
    setClocking(true);
    try {
      const record = await sendJson<AttendanceRecord>("/api/me/attendance/clock", "POST", { action });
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

  const withdrawChange = async (q: AttendanceChangeRequest) => {
    const ok = await confirm({
      title: `Withdraw ${q.request_no}?`,
      description: `Your request to change ${format(parseISO(q.attendance_date), "EEE d MMM")}. It stays in your list as cancelled.`,
      confirmLabel: "Withdraw",
      tone: "danger",
    });
    if (!ok) return;

    try {
      await sendJson(`/api/me/attendance/requests/${q.id}/withdraw`, "POST");
      toast.success(`${q.request_no} withdrawn`);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not withdraw the request");
    }
  };

  const withdraw = async (row: LeaveRequest) => {
    const ok = await confirm({
      title: `Withdraw ${row.leave_no}?`,
      description: `${row.leave_type_name}, ${formatLeaveRange(row.start_date, row.end_date)}. It stays in your list as cancelled.`,
      confirmLabel: "Withdraw",
      tone: "danger",
    });
    if (!ok) return;

    try {
      await sendJson(`/api/me/leaves/${row.id}/withdraw`, "POST");
      toast.success(`${row.leave_no} withdrawn`);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not withdraw the request");
    }
  };

  if (profileError) {
    return (
      <div className={`${cardClass} p-6 text-center text-sm text-rose-600`}>{profileError.message}</div>
    );
  }

  if (!profile) {
    return (
      <div className="space-y-4">
        <div className={`${cardClass} h-32 animate-pulse`} />
        <div className={`${cardClass} h-24 animate-pulse`} />
      </div>
    );
  }

  const emp = profile.employee;
  const displayName = emp?.name || profile.user.name || profile.user.email;
  const subtitle = [emp?.job_title || emp?.designation_name, emp?.department_name].filter(Boolean).join(" · ");

  /* This month's days */
  const options = attendance?.options;
  const month = attendance?.month;
  const monthKey = month?.month ?? options?.today.slice(0, 7) ?? format(new Date(), "yyyy-MM");
  const today = options?.today ?? format(new Date(), "yyyy-MM-dd");
  const [my, mm] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(my, mm, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(my, mm - 1, 1)).getUTCDay() + 6) % 7; // Monday first
  const days = Array.from({ length: daysInMonth }, (_, i) => `${monthKey}-${String(i + 1).padStart(2, "0")}`);
  const workHours = options?.workHours ?? settings;
  const states = days.map((d) => {
    const cell = month?.cells.find((c) => c.date === d) ?? null;
    const leave = month?.leaves.find((l) => l.date === d) ?? null;
    return { date: d, cell, state: dayState(cell, leave, isWorkingDay(d, workHours), d, today) };
  });
  const tally = (...match: string[]) => states.filter((s) => match.includes(s.state)).length;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "My Profile" }]} />

      {/* WHO */}
      <section className={`${cardClass} overflow-hidden`}>
        <div className="h-16 bg-gradient-to-r from-emerald-800 to-emerald-600" />
        <div className="flex flex-col gap-3 px-5 pb-5 sm:flex-row sm:items-start">
          <span className="-mt-8 flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-4 border-white bg-emerald-100 text-xl font-bold text-emerald-800 dark:border-[#11161D] dark:bg-emerald-900 dark:text-emerald-200">
            {initials(displayName)}
          </span>
          <div className="min-w-0 flex-1 sm:pt-3">
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold text-slate-900 dark:text-slate-100">
              {displayName}
              {profile.is_company_admin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900">
                  <Icon icon="tabler:crown" />
                  Company admin
                </span>
              )}
            </h1>
            <p className="text-sm text-slate-500">
              {subtitle || profile.user.email}
              {emp?.employee_code ? ` · ${emp.employee_code}` : ""}
            </p>
          </div>
          {profile.roles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 sm:pt-4">
              {profile.roles.map((r) => (
                <span
                  key={r}
                  className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {r}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SIGN-IN SECURITY: password and two-factor authentication */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ChangePasswordCard email={profile.user.email} slug={slug} />
        <TwoFactorCard email={profile.user.email} slug={slug} />
      </div>

      {profile.is_company_admin && (
        <section className={`${cardClass} p-4`}>
          <SectionTitle icon="tabler:crown" title="Admin shortcuts" />
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {ADMIN_LINKS.map((l) => (
              <Link
                key={l.href}
                href={`/${slug}/${l.href}`}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-emerald-950/30"
              >
                <Icon icon={l.icon} className="text-lg text-emerald-700" />
                {l.label}
              </Link>
            ))}
          </div>
        </section>
      )}

      {!emp ? (
        <section className={`${cardClass} flex items-start gap-3 p-5`}>
          <Icon icon="tabler:link-off" className="mt-0.5 shrink-0 text-2xl text-slate-400" />
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">Your login isn&apos;t linked to an employee record</div>
            <p className="mt-0.5 text-sm text-slate-500">
              Checking in and asking for leave need an employee record. Ask HR to link your login ({profile.user.email}) to it.
            </p>
          </div>
        </section>
      ) : (
        <>
          {/* TODAY */}
          {options?.me ? (
            options.settings.allow_self_check_in ? (
              <MyDayCard me={options.me} options={options} onClock={(a) => void clock(a)} clocking={clocking} />
            ) : (
              <section className={`${cardClass} flex items-center gap-3 p-4 text-sm text-slate-600 dark:text-slate-300`}>
                <Icon icon="tabler:fingerprint-off" className="shrink-0 text-2xl text-slate-400" />
                Self check-in is switched off. HR marks your attendance.
              </section>
            )
          ) : (
            <div className={`${cardClass} h-20 animate-pulse`} />
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            {/* LEAVE */}
            <section className={`${cardClass} p-4 xl:col-span-2`}>
              <SectionTitle icon="tabler:beach" title={`My leave · ${year}`}>
                <button
                  type="button"
                  disabled={!leaveOptions}
                  onClick={() => {
                    setEditing(null);
                    setRequestOpen(true);
                  }}
                  className={primaryButtonClass}
                >
                  <Icon icon="tabler:plus" />
                  Ask for leave
                </button>
              </SectionTitle>

              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {!summary
                  ? [0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />)
                  : balances.map((b) => (
                      <div key={b.leave_type_id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                          <span className={`h-2 w-2 rounded-full ${COLOR_STYLES[b.color].dot}`} />
                          <span className="truncate">{b.leave_type_name}</span>
                        </div>
                        <div className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {b.remaining === null
                            ? `${formatLeaveDays(b.taken)} taken`
                            : `${formatLeaveDays(Math.max(b.remaining, 0))} left`}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {b.remaining === null ? "Taken as needed" : `${formatLeaveDays(b.taken)} taken`}
                          {b.pending > 0 ? ` · ${formatLeaveDays(b.pending)} waiting` : ""}
                        </div>
                      </div>
                    ))}
              </div>

              {!requests ? (
                <div className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ) : requests.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">You haven&apos;t asked for any leave this year.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {requests.map((r) => {
                    const status = STATUS_STYLES[r.status];
                    return (
                      <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${COLOR_STYLES[r.leave_type_color].chip}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${COLOR_STYLES[r.leave_type_color].dot}`} />
                              {r.leave_type_name}
                            </span>
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {formatLeaveRange(r.start_date, r.end_date)}
                            </span>
                            <span className="text-sm text-slate-500">· {formatLeaveDays(r.total_days)}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                            <span>{r.leave_no}</span>
                            {leaveDetail(r, settings) && <span>· {leaveDetail(r, settings)}</span>}
                            {r.decision_note && <span className="italic">· “{r.decision_note}”</span>}
                            {r.attachment_count > 0 && (
                              <button
                                type="button"
                                onClick={() => setProofFor(r)}
                                className="inline-flex items-center gap-0.5 font-medium text-emerald-800 hover:underline dark:text-emerald-300"
                              >
                                <Icon icon="tabler:paperclip" />
                                {r.attachment_count} {r.attachment_count === 1 ? "file" : "files"}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${status.className}`}>
                            <Icon icon={status.icon} className="text-sm" />
                            {status.label}
                          </span>
                          {r.status === "pending" && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditing(r);
                                  setRequestOpen(true);
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Icon icon="tabler:pencil" />
                                Change
                              </button>
                              <button
                                type="button"
                                onClick={() => void withdraw(r)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Icon icon="tabler:arrow-back-up" />
                                Withdraw
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* DETAILS */}
            <section className={`${cardClass} p-4`}>
              <SectionTitle icon="tabler:id-badge-2" title="My details" />
              <div className="space-y-3">
                <Detail icon="tabler:mail" label="Work email" value={emp.work_email || profile.user.email} />
                <Detail icon="tabler:phone" label="Phone" value={emp.mobile || emp.phone || emp.work_telephone} />
                <Detail icon="tabler:building" label="Department" value={emp.department_name} />
                <Detail icon="tabler:briefcase" label="Job" value={emp.job_title || emp.designation_name} />
                <Detail icon="tabler:user-star" label="Manager" value={emp.manager_name} />
                <Detail
                  icon="tabler:calendar-user"
                  label="Joined"
                  value={emp.hire_date ? format(parseISO(emp.hire_date), "d MMMM yyyy") : null}
                />
                <Detail icon="tabler:map-pin" label="Location" value={[emp.city, emp.country].filter(Boolean).join(", ")} />
                <Detail
                  icon="tabler:beach"
                  label="Holidays a year"
                  value={emp.entitled_holidays === null ? null : formatLeaveDays(emp.entitled_holidays)}
                />
              </div>
              <p className="mt-4 flex items-start gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-900">
                <Icon icon="tabler:lock" className="mt-0.5 shrink-0" />
                HR keeps these details. Ask them if something needs changing.
              </p>
            </section>
          </div>

          {/* ATTENDANCE MONTH */}
          <section className={`${cardClass} p-4`}>
            <SectionTitle icon="tabler:calendar-stats" title="My attendance">
              <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => setPickedMonth(shiftMonth(monthKey, -1))}
                  className="flex h-full w-9 items-center justify-center text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Icon icon="tabler:chevron-left" />
                </button>
                <span className="min-w-[120px] px-2 text-center text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                  {format(parseISO(`${monthKey}-01`), "MMMM yyyy")}
                </span>
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={monthKey >= today.slice(0, 7)}
                  onClick={() => setPickedMonth(shiftMonth(monthKey, 1))}
                  className="flex h-full w-9 items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:hover:bg-slate-800"
                >
                  <Icon icon="tabler:chevron-right" />
                </button>
              </div>
            </SectionTitle>

            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {(
                [
                  ["present", tally("present", "late", "half_day")],
                  ["late", tally("late")],
                  ["absent", tally("absent")],
                  ["leave", tally("leave", "on_leave")],
                ] as const
              ).map(([key, n]) => (
                <span key={key} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ring-1 ${STATE_STYLES[key].chip}`}>
                  <Icon icon={STATE_STYLES[key].icon} />
                  {STATE_STYLES[key].label}: {n}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d} className="pb-1 text-[11px] font-semibold text-slate-400">
                  {d}
                </div>
              ))}
              {Array.from({ length: firstWeekday }, (_, i) => (
                <div key={`gap-${i}`} />
              ))}
              {states.map(({ date, cell, state }) => {
                const style = STATE_STYLES[state];
                const filled = !["unmarked", "day_off", "upcoming"].includes(state);
                const pendingDay = myRequests?.some((q) => q.attendance_date === date && q.status === "pending");
                return (
                  <button
                    type="button"
                    key={date}
                    disabled={date > today}
                    onClick={() => setDayOpen(date)}
                    title={`${format(parseISO(date), "EEE d MMM")}: ${style.label}${
                      cell?.check_in ? ` · ${formatClock(cell.check_in)}${cell.check_out ? `–${formatClock(cell.check_out)}` : ""}` : ""
                    }`}
                    className={`relative flex h-11 flex-col items-center justify-center rounded-md text-xs transition hover:brightness-95 hover:ring-2 hover:ring-emerald-400 disabled:cursor-default disabled:hover:ring-0 ${
                      filled ? style.cell : state === "day_off" ? "bg-slate-50 text-slate-300 dark:bg-slate-900 dark:text-slate-600" : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                    } ${date === today ? "ring-2 ring-emerald-700 ring-offset-1 dark:ring-offset-[#11161D]" : ""}`}
                  >
                    <span className="font-semibold tabular-nums">{Number(date.slice(8))}</span>
                    {filled && <span className="text-[9px] leading-none opacity-90">{style.short}</span>}
                    {pendingDay && (
                      <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-white" title="Change requested" />
                    )}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
              <Icon icon="tabler:hand-click" className="text-sm text-emerald-700" />
              Tap a day to see when you checked in and out, or to ask HR to fix it.
            </p>
          </section>

          {/* CHANGE REQUESTS */}
          {myRequests && myRequests.length > 0 && (
            <section className={`${cardClass} p-4`}>
              <SectionTitle icon="tabler:clock-edit" title="My attendance change requests" />
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {myRequests.map((q) => {
                  const st = STATUS_STYLES[q.status];
                  return (
                    <li key={q.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                      <button type="button" onClick={() => setDayOpen(q.attendance_date)} className="min-w-0 flex-1 text-left">
                        <div className="text-sm font-semibold text-slate-900 hover:underline dark:text-slate-100">
                          {format(parseISO(q.attendance_date), "EEE d MMM yyyy")}
                          <span className="ml-2 font-normal text-slate-500">→ {describeRequest(q)}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {q.request_no} · “{q.reason}”
                          {q.decision_note && q.status !== "cancelled" ? ` · HR: “${q.decision_note}”` : ""}
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${st.className}`}>
                          <Icon icon={st.icon} className="text-sm" />
                          {st.label}
                        </span>
                        {q.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => void withdrawChange(q)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Icon icon="tabler:arrow-back-up" />
                            Withdraw
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {dayOpen && (
        <MyDayDialog
          key={dayOpen}
          date={dayOpen}
          onClose={() => setDayOpen(null)}
          onRequested={refresh}
        />
      )}

      {requestOpen && leaveOptions && (
        <LeaveRequestDialog
          key={editing?.id ?? "new"}
          open
          apiBase="/api/me/leaves"
          options={leaveOptions}
          balances={summary?.balances ?? []}
          editing={editing}
          onClose={() => {
            setRequestOpen(false);
            setEditing(null);
          }}
          onSaved={refresh}
        />
      )}

      {proofFor && (
        <Dialog open onOpenChange={(next) => !next && setProofFor(null)}>
          <DialogContent className="max-w-md">
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
              <Icon icon="tabler:paperclip" className="text-2xl text-emerald-700" />
              Proof for {proofFor.leave_no}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {proofFor.leave_type_name} · {formatLeaveRange(proofFor.start_date, proofFor.end_date)}
            </DialogDescription>
            <AttachmentLinks module="leave" recordId={proofFor.id} title="Files" />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
