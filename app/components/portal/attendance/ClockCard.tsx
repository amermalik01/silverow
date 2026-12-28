// app/components/portal/attendance/ClockCard.tsx
// Today: the network I'm on, whether I'm clocked in, and the Clock In / Clock Out buttons.

"use client";

import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { STATE_STYLES, duration, leaveLabel } from "@/app/components/hr/attendance/attendanceUi";
import { useServerMinutes } from "@/app/components/hr/attendance/useServerMinutes";
import { cardClass, primaryButtonClass, secondaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import { formatClock, minutesToTime, timeToMinutes } from "@/lib/hr/leave-days";
import type { AttendanceNetwork, AttendanceOptions, MyAttendanceDay } from "@/types/hr/attendance";

const NETWORK: Record<AttendanceNetwork["status"], { icon: string; label: string; chip: string }> = {
  approved: {
    icon: "tabler:shield",
    label: "IP Secured – Within Approved Network",
    chip: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200",
  },
  blocked: {
    icon: "tabler:shield-x",
    label: "Outside Approved Network",
    chip: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200",
  },
  open: {
    icon: "tabler:shield",
    label: "Your IP is saved when you clock",
    chip: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200",
  },
};

/** What today looks like, and which button can be used. */
function describeDay(me: MyAttendanceDay, minutesNow: number): { title: string; detail: string; action: "in" | "out" | null } {
  const r = me.record;

  if (r?.check_in && !r.check_out) {
    const soFar = duration(Math.max(0, minutesNow - timeToMinutes(r.check_in)));
    const late = r.late_minutes ? ` · ${duration(r.late_minutes)} late` : "";
    return { title: "Clocked In", detail: `Since ${formatClock(r.check_in)} · ${soFar} so far${late}`, action: "out" };
  }
  if (r?.check_in && r.check_out) {
    return {
      title: "Clocked Out",
      detail: `${formatClock(r.check_in)} – ${formatClock(r.check_out)} · worked ${duration(r.worked_minutes)}`,
      action: null,
    };
  }
  if (r) return { title: STATE_STYLES[r.status].label, detail: "HR has already recorded your day.", action: null };
  if (me.leave?.duration_type === "full") {
    return { title: "On Leave", detail: `You're on ${leaveLabel(me.leave)} today.`, action: null };
  }
  return { title: "Not Clocked In", detail: me.leave ? `You have ${leaveLabel(me.leave)} today.` : "", action: "in" };
}

export default function ClockCard({
  me,
  options,
  onClock,
  clocking,
}: {
  me: MyAttendanceDay;
  options: AttendanceOptions;
  onClock: (action: "in" | "out") => void;
  clocking: boolean;
}) {
  const minutesNow = useServerMinutes(options.now);
  const { title, detail, action } = describeDay(me, minutesNow);
  const { network, settings, workHours } = options;
  const net = NETWORK[network.status];
  const canClock = settings.allow_self_check_in && network.status !== "blocked";

  const button = (kind: "in" | "out") => {
    const ready = action === kind;
    return (
      <button
        type="button"
        disabled={!ready || !canClock || clocking}
        onClick={() => onClock(kind)}
        className={`${ready ? primaryButtonClass : secondaryButtonClass} w-full sm:w-36`}
      >
        <Icon
          icon={ready && clocking ? "tabler:loader-2" : kind === "in" ? "lucide:circle-play" : "lucide:circle-stop"}
          className={`text-lg ${ready && clocking ? "animate-spin" : ""}`}
        />
        {kind === "in" ? "Clock In" : "Clock Out"}
      </button>
    );
  };

  return (
    <section className={`${cardClass} grid overflow-hidden lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
      {/* WHERE I AM */}
      <div className="flex items-start gap-4 border-b border-slate-200 bg-emerald-50/60 p-5 lg:border-b-0 lg:border-r dark:border-slate-800 dark:bg-emerald-950/20">
        <Icon icon={net.icon} className={`shrink-0 text-[40px] ${network.status === "blocked" ? "text-rose-600" : "text-emerald-700 dark:text-emerald-400"}`} />
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Attendance Policy</h2>
          <span className={`mt-1.5 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${net.chip}`}>
            <Icon icon={network.status === "blocked" ? "tabler:circle-x-filled" : "tabler:circle-check-filled"} className="shrink-0 text-base" />
            {net.label}
          </span>
          <div className="mt-2 break-all text-sm text-slate-700 dark:text-slate-300">
            IP: <span className="font-semibold tabular-nums">{network.ip ?? "not found"}</span>
            {network.name && (
              <>
                <span className="mx-2 text-slate-300 dark:text-slate-600">|</span>
                Location: {network.name}
              </>
            )}
            {network.status === "blocked" && (
              <span className="mt-0.5 block break-normal">Connect to your work network to clock in or out.</span>
            )}
          </div>
        </div>
      </div>

      {/* TODAY */}
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500">Current status</div>
          <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400">{title}</div>
          <div className="text-sm tabular-nums text-slate-600 dark:text-slate-300">
            {format(parseISO(options.today), "EEE, d MMM yyyy")} · {formatClock(minutesToTime(minutesNow % 1440))}
          </div>
          {detail && <div className="mt-1 text-sm font-medium text-emerald-800 dark:text-emerald-300">{detail}</div>}
          <div className="mt-1 text-xs text-slate-500">
            Work hours: {formatClock(workHours.work_start)} – {formatClock(workHours.work_end)}
          </div>
          {!settings.allow_self_check_in && (
            <div className="mt-1 text-xs text-slate-500">Self check-in is switched off. HR marks your attendance.</div>
          )}
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
          {button("in")}
          {button("out")}
        </div>
      </div>
    </section>
  );
}
