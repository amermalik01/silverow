// app/components/hr/attendance/AttendanceSettingsTab.tsx
// When someone counts as late, which clock to use, and who can check themselves in from where.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { WEEKDAYS, formatClock } from "@/lib/hr/leave-days";
import type { ApprovedNetwork, AttendanceNetwork, AttendanceSettings } from "@/types/hr/attendance";
import type { LeaveSettings } from "@/types/hr/leave";

import { inputClass, primaryButtonClass, selectClass, sendJson } from "../leaves/leaveUi";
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
  /** The network HR is on now, offered as a quick choice. */
  network: AttendanceNetwork;
  onSaved: () => void;
};

export default function AttendanceSettingsTab({ settings, workHours, network, onSaved }: Props) {
  const [grace, setGrace] = useState(settings.late_after_minutes);
  const [zone, setZone] = useState(settings.time_zone);
  const [selfCheckIn, setSelfCheckIn] = useState(settings.allow_self_check_in);
  const [networks, setNetworks] = useState<ApprovedNetwork[]>(settings.approved_networks);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = zoneList(zone);
  const days = WEEKDAYS.filter((d) => workHours.working_days.includes(d.value))
    .map((d) => d.short)
    .join(", ");

  const setNetwork = (index: number, change: Partial<ApprovedNetwork>) =>
    setNetworks((list) => list.map((n, i) => (i === index ? { ...n, ...change } : n)));

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      await sendJson("/api/hr/attendance/settings", "PUT", {
        late_after_minutes: grace,
        time_zone: zone,
        allow_self_check_in: selfCheckIn,
        approved_networks: networks,
      });
      toast.success("Attendance settings saved");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="p-4"
    >
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="space-y-5">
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
        </div>

        <div className="space-y-5">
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

          {selfCheckIn && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-slate-900 dark:text-slate-100">Approved networks</legend>
              <p className="text-xs text-slate-500">
                {networks.length === 0
                  ? "People can check in from anywhere. Add your office network to allow it only from there."
                  : "People can check in and out only from these networks."}
              </p>

              {networks.map((n, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={n.name}
                    onChange={(e) => setNetwork(i, { name: e.target.value })}
                    placeholder="UK Office"
                    aria-label="Network name"
                    maxLength={60}
                    className={inputClass}
                  />
                  <input
                    value={n.address}
                    onChange={(e) => setNetwork(i, { address: e.target.value })}
                    placeholder="203.0.113.10"
                    aria-label="IP address or range"
                    className={inputClass}
                  />
                  <button
                    type="button"
                    aria-label={`Take ${n.name || "this network"} off the list`}
                    onClick={() => setNetworks((list) => list.filter((_, x) => x !== i))}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Icon icon="tabler:x" />
                  </button>
                </div>
              ))}

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => setNetworks((list) => [...list, { name: "", address: "" }])}
                  className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  + Add a network
                </button>
                {network.ip && !networks.some((n) => n.address === network.ip) && (
                  <button
                    type="button"
                    onClick={() => setNetworks((list) => [...list, { name: "", address: network.ip ?? "" }])}
                    className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    + Add the network I&apos;m on ({network.ip})
                  </button>
                )}
              </div>
            </fieldset>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button type="submit" disabled={saving} className={primaryButtonClass}>
          <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={saving ? "animate-spin" : ""} />
          Save settings
        </button>
      </div>
    </form>
  );
}
