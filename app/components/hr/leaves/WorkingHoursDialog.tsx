// app/components/hr/leaves/WorkingHoursDialog.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  WEEKDAYS,
  formatClock,
  formatMinutes,
  halfDayBreak,
  minutesToTime,
  timeSlots,
  workdayMinutes,
} from "@/lib/hr/leave-days";
import type { LeaveSettings } from "@/types/hr/leave";

import { primaryButtonClass, secondaryButtonClass, selectClass, sendJson } from "./leaveUi";

type Props = {
  open: boolean;
  settings: LeaveSettings;
  onClose: () => void;
  onSaved: () => void;
};

const ALL_TIMES = timeSlots("00:00", "23:30", 30);

export default function WorkingHoursDialog({ open, settings, onClose, onSaved }: Props) {
  const [start, setStart] = useState(settings.work_start);
  const [end, setEnd] = useState(settings.work_end);
  const [workingDays, setWorkingDays] = useState<number[]>(settings.working_days);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const draft: LeaveSettings = { work_start: start, work_end: end, working_days: workingDays };
  const valid = end > start && workingDays.length > 0;
  const middle = valid ? minutesToTime(halfDayBreak(draft)) : start;

  const toggleDay = (day: number) =>
    setWorkingDays((days) => (days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b)));

  const save = async () => {
    setError("");
    if (end <= start) return setError("The day has to end after it starts.");
    if (!workingDays.length) return setError("Pick at least one working day.");

    setSaving(true);
    try {
      await sendJson("/api/hr/leaves/settings", "PUT", draft);
      toast.success("Working hours saved");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save working hours");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg gap-0 overflow-y-auto p-0">
        <div className="border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:clock-cog" className="text-2xl text-emerald-700" />
            Working hours
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-slate-500">
            Used to work out half days and short leave, and which days are days off.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 py-5">
          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Work day</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Starts at
                <select value={start} onChange={(e) => setStart(e.target.value)} className={selectClass}>
                  {ALL_TIMES.map((t) => (
                    <option key={t} value={t}>
                      {formatClock(t)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Ends at
                <select value={end} onChange={(e) => setEnd(e.target.value)} className={selectClass}>
                  {ALL_TIMES.filter((t) => t > start).map((t) => (
                    <option key={t} value={t}>
                      {formatClock(t)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Working days</h3>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = workingDays.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => toggleDay(d.value)}
                    aria-pressed={on}
                    aria-label={d.long}
                    className={`rounded-lg py-2 text-xs font-semibold transition ${
                      on
                        ? "bg-emerald-800 text-white shadow-sm"
                        : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">Days that aren&apos;t picked count as days off (weekends).</p>
          </section>

          {valid && (
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex items-center gap-2 font-semibold">
                <Icon icon="tabler:info-circle" className="text-lg" />A working day is {formatMinutes(workdayMinutes(draft))}
              </div>
              <ul className="mt-1.5 space-y-0.5 pl-7 text-xs">
                <li>
                  First half: {formatClock(start)} – {formatClock(middle)}
                </li>
                <li>
                  Second half: {formatClock(middle)} – {formatClock(end)}
                </li>
                <li>Short leave can be booked in half-hour steps inside these hours.</li>
              </ul>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0 text-lg" />
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/40">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={saving || !valid} className={primaryButtonClass}>
            <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={saving ? "animate-spin" : ""} />
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
