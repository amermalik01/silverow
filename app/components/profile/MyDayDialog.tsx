// app/components/profile/MyDayDialog.tsx
// One of my days: when I checked in and out, and a simple way to ask HR to fix it.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";
import { toast } from "sonner";

import { STATE_STYLES, dayState, duration, leaveLabel } from "@/app/components/hr/attendance/attendanceUi";
import {
  STATUS_STYLES,
  fetchData,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  sendJson,
} from "@/app/components/hr/leaves/leaveUi";
import TimeSelect from "@/app/components/shared/TimeSelect";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatClock } from "@/lib/hr/leave-days";
import type { AttendanceChangeRequest, MyAttendanceDayDetail } from "@/types/hr/attendance";

type Props = {
  date: string;
  onClose: () => void;
  /** Told when a request is sent, so lists can refresh. */
  onRequested: () => void;
};

function TimeBox({ label, value, icon }: { label: string; value: string; icon: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        <Icon icon={icon} className="text-sm text-emerald-700" />
        {label}
      </div>
      <div className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{value}</div>
    </div>
  );
}

function minutesBetween(from: string, to: string): number {
  const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return toMinutes(to) - toMinutes(from);
}

export function describeRequest(r: Pick<AttendanceChangeRequest, "requested_status" | "requested_check_in" | "requested_check_out">): string {
  const kind = r.requested_status === "half_day" ? "Half day" : "Full day";
  const out = r.requested_check_out ? formatClock(r.requested_check_out) : "no check-out";
  return `${kind}, ${formatClock(r.requested_check_in)} – ${out}`;
}

export default function MyDayDialog({ date, onClose, onRequested }: Props) {
  const { data, error, mutate } = useSWR<MyAttendanceDayDetail, Error>(
    `/api/me/attendance/day?date=${date}`,
    fetchData<MyAttendanceDayDetail>,
  );

  const [asking, setAsking] = useState(false);
  const [kind, setKind] = useState<"present" | "half_day">("present");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  const record = data?.record ?? null;
  const state = data ? dayState(record, data.leave, data.is_working_day, date, data.today) : null;
  const style = state ? STATE_STYLES[state] : null;
  const pending = data?.request?.status === "pending" ? data.request : null;
  const onFullLeave = data?.leave?.duration_type === "full";
  const canAsk = Boolean(data && date <= data.today && !pending && !onFullLeave);

  const startAsking = () => {
    setKind(record?.status === "half_day" ? "half_day" : "present");
    setCheckIn(record?.check_in?.slice(0, 5) ?? "");
    setCheckOut(record?.check_out?.slice(0, 5) ?? "");
    setReason("");
    setProblem("");
    setAsking(true);
  };

  const send = async () => {
    setProblem("");
    if (!checkIn) return setProblem("Add the time you came in.");
    if (checkOut && checkOut <= checkIn) return setProblem("Check-out has to be after check-in.");
    if (reason.trim().length < 3) return setProblem("Tell HR what happened, e.g. “Forgot to check out”.");

    setSaving(true);
    try {
      const saved = await sendJson<AttendanceChangeRequest>("/api/me/attendance/requests", "POST", {
        attendance_date: date,
        requested_status: kind,
        requested_check_in: checkIn,
        requested_check_out: checkOut || null,
        reason,
      });
      toast.success(`Sent to HR as ${saved.request_no}`, { description: "You'll see here when they decide." });
      setAsking(false);
      await mutate();
      onRequested();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not send your request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:calendar-event" className="text-2xl text-emerald-700" />
          {format(parseISO(date), "EEEE d MMMM yyyy")}
        </DialogTitle>
        <DialogDescription className="sr-only">Your attendance for this day</DialogDescription>

        {error ? (
          <p className="text-sm text-rose-600">{error.message}</p>
        ) : !data || !style ? (
          <div className="space-y-2">
            <div className="h-8 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-20 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${style.chip}`}>
                <Icon icon={style.icon} />
                {style.label}
              </span>
              {record && (
                <span className="text-xs text-slate-500">
                  {record.source === "self" ? "You checked in yourself" : `Recorded by ${record.updated_by_name ?? "HR"}`}
                </span>
              )}
            </div>

            {data.leave && (
              <p className="flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                <Icon icon="tabler:calendar-plus" className="shrink-0 text-lg" />
                {leaveLabel(data.leave)} ({data.leave.leave_no})
              </p>
            )}

            {record && (record.status === "present" || record.status === "half_day") ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <TimeBox label="Checked in" value={record.check_in ? formatClock(record.check_in) : "—"} icon="tabler:login-2" />
                <TimeBox label="Checked out" value={record.check_out ? formatClock(record.check_out) : "—"} icon="tabler:logout-2" />
                <TimeBox label="Worked" value={record.check_out ? duration(record.worked_minutes) : "—"} icon="tabler:clock" />
                <TimeBox label="Late by" value={record.late_minutes ? duration(record.late_minutes) : "On time"} icon="tabler:clock-exclamation" />
              </div>
            ) : (
              !data.leave && (
                <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  {date > data.today
                    ? "This day hasn't happened yet."
                    : record
                      ? `HR recorded this day as ${style.label.toLowerCase()}.`
                      : data.is_working_day
                        ? "Nothing was recorded for this day."
                        : "This was a day off."}
                </p>
              )
            )}

            {record?.remarks && <p className="text-xs italic text-slate-500">Note: “{record.remarks}”</p>}

            {/* The latest request for this day */}
            {data.request && !asking && (
              <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    You asked for: {describeRequest(data.request)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLES[data.request.status].className}`}
                  >
                    <Icon icon={STATUS_STYLES[data.request.status].icon} />
                    {STATUS_STYLES[data.request.status].label}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {data.request.request_no} · “{data.request.reason}”
                  {data.request.decision_note && data.request.status !== "cancelled"
                    ? ` · HR: “${data.request.decision_note}”`
                    : ""}
                </p>
              </div>
            )}

            {asking ? (
              <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">What should this day show?</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "present", label: "Full day", icon: "tabler:sun" },
                      { value: "half_day", label: "Half day", icon: "tabler:circle-half-2" },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => setKind(o.value)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                        kind === o.value
                          ? "border-emerald-600 bg-white text-emerald-900 ring-1 ring-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-200"
                          : "border-slate-200 bg-white text-slate-600 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      }`}
                    >
                      <Icon icon={o.icon} className="text-lg" />
                      {o.label}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    <div className="flex items-center gap-1">
                      <Icon icon="tabler:login-2" className="text-sm text-emerald-700" />
                      I came in at
                    </div>
                    <TimeSelect label="Came in" value={checkIn} onChange={setCheckIn} fallbackHour={9} />
                  </div>
                  <div className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    <div className="flex items-center gap-1">
                      <Icon icon="tabler:logout-2" className="text-sm text-emerald-700" />
                      I left at <span className="font-normal text-slate-400">(optional)</span>
                    </div>
                    <TimeSelect label="Left" value={checkOut} onChange={setCheckOut} fallbackHour={5} clearable />
                  </div>
                </div>
                {checkIn && checkOut && checkOut > checkIn && (
                  <p className="text-xs text-slate-500">
                    That&apos;s {duration(minutesBetween(checkIn, checkOut))} at work (before any break).
                  </p>
                )}
                <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  What happened?
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={2}
                    maxLength={500}
                    placeholder="e.g. Forgot to check out, phone died, was at a client meeting…"
                    className={`${inputClass} h-auto py-2`}
                  />
                </label>
                {problem && (
                  <p className="flex items-start gap-1.5 text-sm text-rose-700 dark:text-rose-300">
                    <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0" />
                    {problem}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={saving} onClick={() => setAsking(false)} className={secondaryButtonClass}>
                    Back
                  </button>
                  <button type="button" disabled={saving} onClick={() => void send()} className={primaryButtonClass}>
                    <Icon icon={saving ? "tabler:loader-2" : "tabler:send"} className={saving ? "animate-spin" : ""} />
                    {saving ? "Sending…" : "Send to HR"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <span className="text-xs text-slate-500">
                  {pending
                    ? "HR is looking at your request for this day."
                    : onFullLeave
                      ? "You were on leave. Ask HR if you actually came in."
                      : date > data.today
                        ? "You can ask for changes once the day has passed."
                        : "Something wrong? HR can fix it for you."}
                </span>
                {canAsk && (
                  <button type="button" onClick={startAsking} className={primaryButtonClass}>
                    <Icon icon="tabler:edit" />
                    Ask HR to fix this day
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
