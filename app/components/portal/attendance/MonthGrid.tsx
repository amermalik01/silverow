// app/components/portal/attendance/MonthGrid.tsx
// One month of my attendance, a tile per day. Used by My Attendance and My Profile.

"use client";

import { format, parseISO } from "date-fns";

import { STATE_STYLES, type DayState, type MonthDay } from "@/app/components/hr/attendance/attendanceUi";
import { formatClock } from "@/lib/hr/leave-days";

import { CalendarDays, CalendarLegend, type CalendarTone } from "../PortalCalendar";

const LOOKS: Record<DayState, { tone: CalendarTone; icon?: string }> = {
  present: { tone: "green", icon: "tabler:circle-check-filled" },
  late: { tone: "orange", icon: "tabler:clock" },
  half_day: { tone: "teal", icon: "tabler:circle-half-2" },
  absent: { tone: "rose", icon: "tabler:x" },
  leave: { tone: "amber", icon: "tabler:umbrella" },
  on_leave: { tone: "amber", icon: "tabler:umbrella" },
  holiday: { tone: "violet", icon: "tabler:confetti" },
  unmarked: { tone: "grey" },
  day_off: { tone: "faint" },
  upcoming: { tone: "faint" },
};

const LEGEND: { label: string; states: DayState[] }[] = [
  { label: "Present", states: ["present"] },
  { label: "Late", states: ["late"] },
  { label: "Half day", states: ["half_day"] },
  { label: "Absent", states: ["absent"] },
  { label: "On leave", states: ["leave", "on_leave"] },
  { label: "Holiday", states: ["holiday"] },
  { label: "Not recorded", states: ["unmarked"] },
];

export default function MonthGrid({
  days,
  today,
  pendingDates,
  onPick,
}: {
  days: MonthDay[];
  today: string;
  /** Days with a change request waiting for HR. */
  pendingDates: string[];
  onPick: (date: string) => void;
}) {
  if (days.length === 0) return null;

  const byDate = new Map(days.map((d) => [d.date, d]));

  return (
    <>
      <CalendarDays
        month={days[0].date.slice(0, 7)}
        today={today}
        describe={(date) => {
          const day = byDate.get(date);
          const state = day?.state ?? "upcoming";
          const cell = day?.cell;
          const times = cell?.check_in
            ? ` · ${formatClock(cell.check_in)}${cell.check_out ? `–${formatClock(cell.check_out)}` : ""}`
            : "";

          return {
            ...LOOKS[state],
            title: `${format(parseISO(date), "EEE d MMM")}: ${STATE_STYLES[state].label}${times}`,
            dot: pendingDates.includes(date) ? "Change requested" : undefined,
            onClick: date > today ? undefined : () => onPick(date),
          };
        }}
      />
      <CalendarLegend
        items={LEGEND.filter((l) => days.some((d) => l.states.includes(d.state) && !(d.state === "unmarked" && d.date === today))).map((l) => ({
          label: l.label,
          ...LOOKS[l.states[0]],
        }))}
      />
    </>
  );
}
