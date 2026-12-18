// app/components/hr/leaves/LeaveCalendarTab.tsx

"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import useSWR from "swr";

import { describePartDay, isoWeekday, leaveWindow } from "@/lib/hr/leave-days";
import type { LeaveRequest, LeaveSettings } from "@/types/hr/leave";

import { Hint } from "@/components/ui/hint";
import { COLOR_STYLES, fetchData, personStyle } from "./leaveUi";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_PER_DAY = 3;

type ColorBy = "type" | "person";

const COLOR_BY: { value: ColorBy; label: string; icon: string }[] = [
  { value: "type", label: "Leave type", icon: "tabler:category" },
  { value: "person", label: "Person", icon: "tabler:user" },
];

/** Short tag for part-day leave on a calendar chip: "½" or "2h". */
function partTag(r: LeaveRequest, settings: LeaveSettings): string {
  if (r.duration_type === "first_half" || r.duration_type === "second_half") return " ½";
  const window = r.duration_type === "hours" ? leaveWindow(r, settings) : null;
  return window ? ` ${Math.round(((window[1] - window[0]) / 60) * 10) / 10}h` : "";
}

export default function LeaveCalendarTab({
  refreshKey,
  settings,
}: {
  refreshKey: number;
  settings: LeaveSettings;
}) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [colorBy, setColorBy] = useState<ColorBy>("person");
  /** Show only one person's leave. */
  const [focus, setFocus] = useState<string | null>(null);

  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const gridEnd = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
  const from = format(gridStart, "yyyy-MM-dd");
  const to = format(gridEnd, "yyyy-MM-dd");

  const { data, isLoading } = useSWR<LeaveRequest[]>(
    [`/api/hr/leaves?from=${from}&to=${to}`, refreshKey],
    ([url]: [string, number]) => fetchData<LeaveRequest[]>(url),
  );

  const days = useMemo(() => {
    const list: Date[] = [];
    for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) list.push(d);
    return list;
  }, [gridStart, gridEnd]);

  const active = useMemo(
    () => (data ?? []).filter((r) => r.status === "approved" || r.status === "pending"),
    [data],
  );

  /* Everyone (or every leave type) on the calendar this month, for the key. */
  const legend = useMemo(() => {
    const people = new Map<string, { id: string; name: string; count: number }>();
    const types = new Map<string, { id: string; name: string; color: LeaveRequest["leave_type_color"] }>();
    for (const r of active) {
      const p = people.get(r.employee_id) ?? { id: r.employee_id, name: r.employee_name, count: 0 };
      p.count += 1;
      people.set(r.employee_id, p);
      types.set(r.leave_type_id, { id: r.leave_type_id, name: r.leave_type_name, color: r.leave_type_color });
    }
    return {
      people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
      types: [...types.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [active]);

  const focusName = focus ? legend.people.find((p) => p.id === focus)?.name : undefined;

  /** The coloured stripe on a chip: the person's colour, or the leave type's. */
  const stripeColor = (r: LeaveRequest) =>
    colorBy === "person" ? personStyle(r.employee_id).dot : COLOR_STYLES[r.leave_type_color].dot;

  const navButton =
    "flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-emerald-950/40";

  const onDay = (day: Date) => {
    const key = format(day, "yyyy-MM-dd");
    const working = settings.working_days.includes(isoWeekday(key));
    return active.filter(
      (r) =>
        (!focus || r.employee_id === focus) &&
        r.start_date <= key &&
        r.end_date >= key &&
        (working || r.counted_off_days.includes(key)),
    );
  };

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMonth((m) => addMonths(m, -1))}
            className={navButton}
            aria-label="Previous month"
          >
            <Icon icon="tabler:chevron-left" />
          </button>
          <h3 className="flex min-w-[170px] items-center justify-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Icon icon="tabler:calendar-month" className="text-lg" />
            </span>
            {format(month, "MMMM yyyy")}
          </h3>
          <button
            type="button"
            onClick={() => setMonth((m) => addMonths(m, 1))}
            className={navButton}
            aria-label="Next month"
          >
            <Icon icon="tabler:chevron-right" />
          </button>
          <button
            type="button"
            onClick={() => setMonth(startOfMonth(new Date()))}
            disabled={isSameMonth(month, new Date())}
            className="ml-1 h-9 rounded-lg border border-emerald-700 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-default disabled:border-emerald-200 disabled:bg-emerald-50 disabled:text-emerald-700 dark:border-emerald-500 dark:text-emerald-300 dark:hover:bg-emerald-950/40 dark:disabled:border-emerald-900 dark:disabled:bg-emerald-950/40"
          >
            Today
          </button>
          {isLoading && (
            <Icon
              icon="tabler:loader-2"
              className="ml-1 animate-spin text-slate-400"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 w-6 rounded border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40" />
            Approved
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 w-6 rounded border border-dashed border-amber-400 bg-amber-50/60 dark:bg-amber-950/30" />
            Waiting for approval
          </span>
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-slate-600 dark:text-slate-400">Colour by</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
              {COLOR_BY.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setColorBy(o.value)}
                  aria-pressed={colorBy === o.value}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    colorBy === o.value
                      ? "bg-emerald-800 text-white shadow-sm"
                      : "text-slate-600 hover:bg-white hover:text-emerald-800 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <Icon icon={o.icon} />
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {(colorBy === "person" ? legend.people.length : legend.types.length) > 0 && (
        <div className="mb-3 flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto">
          {colorBy === "person" ? (
            <>
              <span className="mr-1 text-xs text-slate-500">
                {focusName ? "Showing only" : "On leave this month — click to show one person:"}
              </span>
              {legend.people.map((p) => {
                const on = focus === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setFocus(on ? null : p.id)}
                    aria-pressed={on}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                      on
                        ? "border-emerald-700 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
                        : focus
                          ? "border-slate-200 text-slate-400 hover:text-slate-700 dark:border-slate-700"
                          : "border-slate-200 text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-emerald-950/40"
                    }`}
                  >
                    <span className={`h-2.5 w-2.5 rounded-full ${personStyle(p.id).dot}`} />
                    {p.name}
                  </button>
                );
              })}
              {focus && (
                <button
                  type="button"
                  onClick={() => setFocus(null)}
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                >
                  <Icon icon="tabler:users" />
                  Show everyone
                </button>
              )}
            </>
          ) : (
            legend.types.map((t) => (
              <span
                key={t.id}
                className="flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                <span className={`h-2.5 w-2.5 rounded-full ${COLOR_STYLES[t.color].dot}`} />
                {t.name}
              </span>
            ))
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 shadow-sm dark:border-slate-800">
        <div className="grid grid-cols-7 border-b border-emerald-100 bg-emerald-50 text-center text-xs font-bold uppercase tracking-wide text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {WEEKDAYS.map((d, i) => (
            <div key={d} className={`py-2.5 ${settings.working_days.includes(i + 1) ? "" : "text-emerald-700/60 dark:text-emerald-400/60"}`}>
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {days.map((day) => {
            const people = onDay(day);
            const inMonth = isSameMonth(day, month);
            const weekend = !settings.working_days.includes(isoWeekday(format(day, "yyyy-MM-dd")));
            const today = isToday(day);

            return (
              <div
                key={day.toISOString()}
                className={`min-h-[104px] border-b border-r border-slate-100 p-1.5 transition-colors dark:border-slate-800 [&:nth-child(7n)]:border-r-0 ${
                  today
                    ? "bg-emerald-50/70 shadow-[inset_0_0_0_2px_rgb(4_120_87)] dark:bg-emerald-950/30"
                    : weekend
                      ? "bg-emerald-50/30 dark:bg-emerald-950/10"
                      : "bg-white hover:bg-emerald-50/30 dark:bg-transparent"
                } ${inMonth ? "" : "opacity-40"}`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                    {today ? "Today" : ""}
                  </span>
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                      today
                        ? "bg-emerald-800 text-white"
                        : weekend
                          ? "text-slate-400 dark:text-slate-500"
                          : "text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {format(day, "d")}
                  </span>
                </div>

                {people.length > 0 && (
                  <div className="space-y-1">
                    {people.slice(0, MAX_PER_DAY).map((r) => (
                      <Hint
                        key={r.id}
                        label={[
                          r.employee_name,
                          r.leave_type_name,
                          describePartDay(r, settings),
                          r.status === "pending" ? "waiting for approval" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        <div
                          className={`flex items-center gap-1.5 overflow-hidden rounded-md border py-0.5 pl-0 pr-1.5 text-[11px] font-semibold ${
                            r.status === "pending"
                              ? "border-dashed border-amber-400 bg-amber-50/60 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                              : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
                          }`}
                        >
                          <span className={`w-1 self-stretch shrink-0 ${stripeColor(r)}`} />
                          <span className="truncate">{r.employee_name.split(" ")[0]}</span>
                          <span className="shrink-0 font-normal opacity-80">{partTag(r, settings)}</span>
                          {r.status === "pending" && <Icon icon="tabler:hourglass" className="ml-auto shrink-0 text-amber-600" />}
                        </div>
                      </Hint>
                    ))}
                    {people.length > MAX_PER_DAY && (
                      <Hint
                        label={people
                          .slice(MAX_PER_DAY)
                          .map((r) => r.employee_name)
                          .join(", ")}
                      >
                        <div className="w-fit rounded px-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300">
                          +{people.length - MAX_PER_DAY} more
                        </div>
                      </Hint>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
