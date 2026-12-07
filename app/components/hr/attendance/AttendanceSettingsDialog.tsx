// app/components/hr/attendance/AttendanceSettingsDialog.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WEEKDAYS, formatClock } from "@/lib/hr/leave-days";
import type { AttendanceSettings } from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { primaryButtonClass, secondaryButtonClass, selectClass, sendJson } from "../leaves/leaveUi";
import { duration } from "./attendanceUi";

const GRACE = [0, 5, 10, 15, 20, 30, 45, 60];

function zoneList(current: string): string[] {
  const all =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [current, "UTC"];
  return all.includes(current) ? all : [current, ...all];
}

type Props = {
  settings: AttendanceSettings;
  workHours: LeaveSettings;
  onClose: () => void;
  onSaved: () => void;
};

export default function AttendanceSettingsDialog({ settings, workHours, onClose, onSaved }: Props) {
  const [grace, setGrace] = useState(settings.late_after_minutes);
  const [zone, setZone] = useState(settings.time_zone);
  const [selfCheckIn, setSelfCheckIn] = useState(settings.allow_self_check_in);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = zoneList(zone);
  const days = WEEKDAYS.filter((d) => workHours.working_days.includes(d.value))
    .map((d) => d.short)
    .join(", ");

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      await sendJson("/api/hr/attendance/settings", "PUT", {
        late_after_minutes: grace,
        time_zone: zone,
        allow_self_check_in: selfCheckIn,
      });
      toast.success("Attendance settings saved");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg gap-0 overflow-y-auto p-0">
        <div className="border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:settings" className="text-2xl text-emerald-700" />
            Attendance settings
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-slate-500">
            When someone counts as late, which clock to use, and whether people can check themselves in.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 py-5">
          <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900">
            <Icon icon="tabler:clock-hour-9" className="mt-0.5 shrink-0 text-lg text-emerald-700" />
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                {formatClock(workHours.work_start)} – {formatClock(workHours.work_end)} · {days}
              </div>
              <div className="text-xs text-slate-500">
                The normal working day. Change it from Leave Management → Working hours.
              </div>
            </div>
          </div>

          <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Late after
            <select value={grace} onChange={(e) => setGrace(Number(e.target.value))} className={selectClass}>
              {GRACE.map((g) => (
                <option key={g} value={g}>
                  {g === 0 ? "Any time after the start" : `${duration(g)} after the start`}
                </option>
              ))}
            </select>
            <span className="block text-xs font-normal text-slate-500">
              {grace === 0
                ? `Coming in after ${formatClock(workHours.work_start)} counts as late.`
                : `Someone coming in up to ${duration(grace)} after ${formatClock(workHours.work_start)} isn't marked late.`}
            </span>
          </label>

          <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Company time zone
            <select value={zone} onChange={(e) => setZone(e.target.value)} className={selectClass}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <span className="flex flex-wrap items-center gap-1 text-xs font-normal text-slate-500">
              Decides what &ldquo;today&rdquo; is and the time stamped on self check-ins.
              {browserZone && browserZone !== zone && (
                <button
                  type="button"
                  onClick={() => setZone(browserZone)}
                  className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  Use {browserZone.replace(/_/g, " ")} (this computer)
                </button>
              )}
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 px-3 py-3 dark:border-slate-700">
            <input
              type="checkbox"
              checked={selfCheckIn}
              onChange={(e) => setSelfCheckIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-700"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                Let people check themselves in and out
              </span>
              <span className="block text-xs text-slate-500">
                Shows a Check in / Check out button to anyone linked to an employee record. The time comes from the
                server, so it can&apos;t be changed.
              </span>
            </span>
          </label>

          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4 dark:border-slate-800">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className={primaryButtonClass}>
            <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={saving ? "animate-spin" : ""} />
            Save
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
