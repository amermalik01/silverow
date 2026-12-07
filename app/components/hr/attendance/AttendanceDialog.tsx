// app/components/hr/attendance/AttendanceDialog.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cameIn, computeAttendance } from "@/lib/hr/attendance-time";
import { formatClock, halfDayBreak, minutesToTime, timeSlots } from "@/lib/hr/leave-days";
import type {
  AttendanceEmployee,
  AttendanceOptions,
  AttendanceRecord,
  AttendanceStatus,
  DayLeave,
} from "@/types/hr/attendance";

import {
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  sendJson,
} from "../leaves/leaveUi";
import { STATE_STYLES, STATUS_CHOICES, duration, leaveLabel } from "./attendanceUi";

const TIMES = timeSlots("00:00", "23:45", 15);
const BREAKS = [0, 15, 30, 45, 60, 75, 90, 120];

type Props = {
  options: AttendanceOptions;
  employees: AttendanceEmployee[];
  /** Editing an existing record, or starting a new one for someone / some day. */
  record: AttendanceRecord | null;
  preset: { employeeId: string; date: string; status?: AttendanceStatus; leave?: DayLeave | null } | null;
  onClose: () => void;
  /** The record as saved; `before` is what it was (null when newly marked). */
  onSaved: (saved: AttendanceRecord, before: AttendanceRecord | null) => void;
};

export default function AttendanceDialog({ options, employees, record, preset, onClose, onSaved }: Props) {
  const hours = options.workHours;
  const editing = record !== null;

  const [employeeId, setEmployeeId] = useState(record?.employee_id ?? preset?.employeeId ?? "");
  const [date, setDate] = useState(record?.attendance_date ?? preset?.date ?? options.today);
  const [status, setStatus] = useState<AttendanceStatus>(record?.status ?? preset?.status ?? "present");
  const [checkIn, setCheckIn] = useState(record?.check_in ?? hours.work_start);
  // Today people may still be at work, so leave "Left at" open; past days default to the normal finish.
  const [checkOut, setCheckOut] = useState(
    record ? (record.check_out ?? "") : date === options.today ? "" : hours.work_end,
  );
  const [breakMinutes, setBreakMinutes] = useState(record?.break_minutes ?? 0);
  const [remarks, setRemarks] = useState(record?.remarks ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const came = cameIn(status);
  const future = date > options.today;
  const leave = preset?.leave ?? null;

  const minutes = computeAttendance(
    { status, check_in: came ? checkIn : null, check_out: came && checkOut ? checkOut : null, break_minutes: breakMinutes },
    hours,
    options.settings,
  );

  const pickStatus = (next: AttendanceStatus) => {
    setStatus(next);
    // Sensible default times for a half day: start of day to the middle of it.
    if (next === "half_day" && !editing) {
      setCheckIn(hours.work_start);
      setCheckOut(minutesToTime(halfDayBreak(hours)));
    }
    if (next === "present" && !editing) {
      setCheckIn(hours.work_start);
      setCheckOut(date === options.today ? "" : hours.work_end);
    }
  };

  const save = async () => {
    setError("");
    if (!employeeId) return setError("Choose who this is for.");
    if (came && !checkIn) return setError("Add the time they came in.");
    if (came && checkOut && checkOut <= checkIn) return setError("Check-out has to be after check-in.");
    if (future && came) return setError("That day hasn't happened yet. You can only plan leave or holidays ahead.");

    const body = {
      status,
      check_in: came ? checkIn : null,
      check_out: came && checkOut ? checkOut : null,
      break_minutes: came ? breakMinutes : 0,
      remarks,
    };

    setSaving(true);
    try {
      const saved = record
        ? await sendJson<AttendanceRecord>(`/api/hr/attendance/${record.id}`, "PUT", body)
        : await sendJson<AttendanceRecord>("/api/hr/attendance", "POST", {
            ...body,
            employee_id: employeeId,
            attendance_date: date,
          });
      onSaved(saved, record);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save attendance");
    } finally {
      setSaving(false);
    }
  };

  const person = employees.find((e) => e.id === employeeId);

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl gap-0 overflow-y-auto p-0">
        <div className="border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            <Icon icon={editing ? "tabler:pencil" : "tabler:user-check"} className="text-2xl text-emerald-700" />
            {editing ? "Change attendance" : "Mark attendance"}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-slate-500">
            {editing
              ? `${record.employee_name} · ${format(parseISO(record.attendance_date), "EEEE d MMMM yyyy")} · ${record.attendance_no}`
              : "Record whether someone came in, and when."}
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 py-5">
          {!editing && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Who
                <select
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  disabled={Boolean(preset?.employeeId)}
                  className={selectClass}
                >
                  <option value="">Choose a person…</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                      {e.employee_code ? ` (${e.employee_code})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Day
                <DatePicker
                  value={date ? parseISO(date) : undefined}
                  onChange={(d) => d && setDate(format(d, "yyyy-MM-dd"))}
                  disabled={Boolean(preset?.date)}
                  placeholder="Pick a date"
                  className={inputClass}
                />
              </label>
            </div>
          )}

          {leave && (
            <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
              <Icon icon="tabler:beach" className="mt-0.5 shrink-0 text-lg" />
              <span>
                {person?.name ?? "This person"} has approved leave: <b>{leaveLabel(leave)}</b> ({leave.leave_no}).
              </span>
            </div>
          )}

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">What happened?</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {STATUS_CHOICES.map((c) => {
                const active = status === c.value;
                const style = STATE_STYLES[c.value];
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => pickStatus(c.value)}
                    className={`flex flex-col items-center gap-1 rounded-lg border-2 px-2 py-2.5 text-center transition ${
                      active
                        ? style.card
                        : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon icon={c.icon} className="text-2xl" />
                    <span className="text-xs font-semibold">{c.label}</span>
                    <span className="hidden text-[10px] leading-tight opacity-70 sm:block">{c.help}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {came && (
            <section className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Came in at
                  <select value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={selectClass}>
                    {TIMES.map((t) => (
                      <option key={t} value={t}>
                        {formatClock(t)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Left at
                  <select value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className={selectClass}>
                    <option value="">Still here</option>
                    {TIMES.filter((t) => t > checkIn).map((t) => (
                      <option key={t} value={t}>
                        {formatClock(t)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Break
                  <select
                    value={breakMinutes}
                    onChange={(e) => setBreakMinutes(Number(e.target.value))}
                    className={selectClass}
                  >
                    {BREAKS.map((b) => (
                      <option key={b} value={b}>
                        {b === 0 ? "No break" : duration(b)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 text-sm dark:border-emerald-900 dark:bg-emerald-950/30">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <span className="flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-200">
                    <Icon icon="tabler:clock-check" className="text-lg" />
                    {checkOut ? `Worked ${duration(minutes.worked_minutes)}` : "Still at work"}
                  </span>
                  {minutes.late_minutes > 0 && (
                    <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300">
                      <Icon icon="tabler:clock-exclamation" />
                      {duration(minutes.late_minutes)} late
                    </span>
                  )}
                  {minutes.early_leave_minutes > 0 && (
                    <span className="flex items-center gap-1 text-rose-700 dark:text-rose-300">
                      <Icon icon="tabler:door-exit" />
                      Left {duration(minutes.early_leave_minutes)} early
                    </span>
                  )}
                  {minutes.overtime_minutes > 0 && (
                    <span className="flex items-center gap-1 text-violet-700 dark:text-violet-300">
                      <Icon icon="tabler:bolt" />
                      {duration(minutes.overtime_minutes)} overtime
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Normal day: {formatClock(hours.work_start)} – {formatClock(hours.work_end)}. Late after{" "}
                  {options.settings.late_after_minutes} min.
                </p>
              </div>
            </section>
          )}

          <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
            Note (optional)
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={came ? "e.g. Doctor's appointment in the morning" : "e.g. Called in sick"}
              maxLength={500}
              className={inputClass}
            />
          </label>

          {error && (
            <p className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              <Icon icon="tabler:alert-circle" className="shrink-0" />
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4 dark:border-slate-800">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className={primaryButtonClass}>
            <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={saving ? "animate-spin" : ""} />
            {editing ? "Save changes" : "Save"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
