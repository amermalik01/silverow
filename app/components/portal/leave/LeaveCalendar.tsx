// app/components/portal/leave/LeaveCalendar.tsx
// My booked leave on a month calendar (approved in green, waiting in amber), and what's coming up next.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { addYears, endOfMonth, format, parseISO } from "date-fns";
import useSWR from "swr";

import { fetchData, formatLeaveRange } from "@/app/components/hr/leaves/leaveUi";
import { formatLeaveDays, isWorkingDay } from "@/lib/hr/leave-days";
import type { LeaveRequest, LeaveSettings } from "@/types/hr/leave";

import { CalendarDays, CalendarHeader } from "../PortalCalendar";
import { PortalCard } from "../PortalCard";

const isBooked = (r: LeaveRequest) => r.status === "approved" || r.status === "pending";

/** The request that takes this day off, leaving out weekends the person didn't count. */
function leaveOn(date: string, requests: LeaveRequest[], settings: LeaveSettings): LeaveRequest | undefined {
  return requests.find(
    (r) =>
      isBooked(r) &&
      r.start_date <= date &&
      r.end_date >= date &&
      (isWorkingDay(date, settings) || r.counted_off_days.includes(date)),
  );
}

export default function LeaveCalendar({ settings, refreshKey }: { settings: LeaveSettings; refreshKey: number }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [month, setMonth] = useState(today.slice(0, 7));

  const first = parseISO(`${month}-01`);
  const last = format(endOfMonth(first), "yyyy-MM-dd");
  const load = ([url]: [string, number]) => fetchData<LeaveRequest[]>(url);

  const { data: inMonth } = useSWR<LeaveRequest[], Error>(
    [`/api/me/leaves?from=${month}-01&to=${last}`, refreshKey],
    load,
    { keepPreviousData: true },
  );
  const { data: ahead } = useSWR<LeaveRequest[], Error>(
    [`/api/me/leaves?from=${today}&to=${format(addYears(parseISO(today), 1), "yyyy-MM-dd")}`, refreshKey],
    load,
    { keepPreviousData: true },
  );

  const upcoming = (ahead ?? []).filter(isBooked).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const next = upcoming[0];

  return (
    <PortalCard icon="tabler:calendar" title="Upcoming Leave">
      <CalendarHeader month={month} onChange={setMonth} />
      <CalendarDays
        month={month}
        today={today}
        describe={(date) => {
          const leave = leaveOn(date, inMonth ?? [], settings);
          if (!leave) return { tone: isWorkingDay(date, settings) ? "grey" : "faint" };

          const approved = leave.status === "approved";
          return {
            tone: approved ? "green" : "amber",
            icon: approved ? "tabler:check" : "tabler:clock",
            title: `${leave.leave_type_name} · ${approved ? "approved" : "waiting for approval"}`,
          };
        }}
      />

      <div
        className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm ${
          next?.status === "pending"
            ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
            : "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        }`}
      >
        <Icon icon={next?.status === "pending" ? "tabler:clock" : "tabler:circle-check"} className="mt-0.5 shrink-0 text-lg" />
        {!ahead ? (
          "Loading…"
        ) : next ? (
          <span>
            <strong>{next.status === "approved" ? "Approved" : "Waiting for approval"}:</strong> {next.leave_type_name},{" "}
            {formatLeaveRange(next.start_date, next.end_date)} ({formatLeaveDays(next.total_days)})
          </span>
        ) : (
          "No leave booked ahead."
        )}
      </div>
    </PortalCard>
  );
}
