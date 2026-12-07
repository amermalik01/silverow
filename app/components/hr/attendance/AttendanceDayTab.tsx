// app/components/hr/attendance/AttendanceDayTab.tsx

"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { Hint } from "@/components/ui/hint";
import type { AttendanceDay, AttendanceDayRow, AttendanceRecord, AttendanceStatus } from "@/types/hr/attendance";

import { initials, inputClass } from "../leaves/leaveUi";
import { STATE_STYLES, clock, dayState, duration, leaveLabel, type DayState } from "./attendanceUi";

type Filter = "all" | "unmarked" | "in" | "late" | "absent" | "away";

const FILTERS: { key: Filter; label: string; match: (s: DayState) => boolean }[] = [
  { key: "all", label: "Everyone", match: () => true },
  { key: "unmarked", label: "Not marked", match: (s) => s === "unmarked" },
  { key: "in", label: "In", match: (s) => s === "present" || s === "late" || s === "half_day" },
  { key: "late", label: "Late", match: (s) => s === "late" },
  { key: "absent", label: "Absent", match: (s) => s === "absent" },
  { key: "away", label: "Leave & holiday", match: (s) => s === "leave" || s === "on_leave" || s === "holiday" },
];

type Props = {
  day: AttendanceDay | undefined;
  loading: boolean;
  error: string | null;
  today: string;
  canCreate: boolean;
  canEdit: boolean;
  busy: boolean;
  onMark: (row: AttendanceDayRow, status?: AttendanceStatus) => void;
  onQuick: (employeeIds: string[], status: AttendanceStatus) => Promise<boolean>;
  onEdit: (record: AttendanceRecord) => void;
};

export default function AttendanceDayTab({
  day,
  loading,
  error,
  today,
  canCreate,
  canEdit,
  busy,
  onMark,
  onQuick,
  onEdit,
}: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const rows = useMemo(
    () =>
      (day?.rows ?? []).map((row) => ({
        row,
        state: dayState(row.record, row.leave, day?.is_working_day ?? true, day?.date ?? today, today),
      })),
    [day, today],
  );

  const future = (day?.date ?? today) > today;
  const markable = (state: DayState) => canCreate && !future && (state === "unmarked" || state === "day_off" || state === "on_leave");

  const term = search.trim().toLowerCase();
  const visible = rows.filter(
    ({ row, state }) =>
      FILTERS.find((f) => f.key === filter)!.match(state) &&
      (!term ||
        row.name.toLowerCase().includes(term) ||
        (row.employee_code ?? "").toLowerCase().includes(term) ||
        (row.department_name ?? "").toLowerCase().includes(term)),
  );

  const selectable = visible.filter(({ state }) => markable(state)).map(({ row }) => row.id);
  const chosen = selectable.filter((id) => selected.has(id));
  const allChosen = selectable.length > 0 && chosen.length === selectable.length;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bulk = async (status: AttendanceStatus) => {
    if (await onQuick(chosen, status)) setSelected(new Set());
  };

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-rose-600">
        <Icon icon="tabler:alert-triangle" className="text-3xl" />
        {error}
      </div>
    );
  }

  return (
    <div className="p-4">
      {/* FILTERS */}
      <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const count = rows.filter(({ state }) => f.match(state)).length;
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                  active
                    ? "bg-emerald-800 text-white dark:bg-emerald-600"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {f.label}
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                    active ? "bg-white/20" : "bg-white text-slate-500 dark:bg-slate-900"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative w-full lg:w-64">
          <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, code or team"
            className={`${inputClass} h-9 pl-9`}
          />
        </div>
      </div>

      {/* BULK BAR */}
      {canCreate && !future && selectable.length > 0 && (
        <div
          className={`mb-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
            chosen.length
              ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30"
              : "border-dashed border-slate-300 dark:border-slate-700"
          }`}
        >
          <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={allChosen}
              onChange={() => setSelected(allChosen ? new Set() : new Set(selectable))}
              className="h-4 w-4 accent-emerald-700"
            />
            {chosen.length
              ? `${chosen.length} selected`
              : `Select all ${selectable.length} not marked yet`}
          </label>
          {chosen.length > 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">Mark as</span>
              {(["present", "absent", "leave", "holiday"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy}
                  onClick={() => void bulk(s)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition hover:brightness-95 disabled:opacity-50 ${STATE_STYLES[s].chip}`}
                >
                  <Icon icon={STATE_STYLES[s].icon} />
                  {STATE_STYLES[s].label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ROWS */}
      {loading && !day ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-14 text-center">
          <Icon icon="tabler:users" className="text-4xl text-slate-300" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {rows.length === 0 ? "No employees to show" : "Nobody matches"}
          </p>
          <p className="text-xs text-slate-500">
            {rows.length === 0 ? "Add active employees first." : "Try another filter or search."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800">
                <th className="w-8 pb-2" />
                <th className="pb-2">Person</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">In</th>
                <th className="pb-2">Out</th>
                <th className="pb-2">Worked</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ row, state }) => {
                const r = row.record;
                const style = STATE_STYLES[state];
                const canPick = markable(state);
                return (
                  <tr
                    key={row.id}
                    className={`border-b border-slate-100 last:border-0 dark:border-slate-800 ${
                      selected.has(row.id) && canPick ? "bg-emerald-50/50 dark:bg-emerald-950/20" : ""
                    }`}
                  >
                    <td className="py-2.5">
                      {canPick && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.name}`}
                          checked={selected.has(row.id)}
                          onChange={() => toggle(row.id)}
                          className="h-4 w-4 accent-emerald-700"
                        />
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                          {initials(row.name)}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-800 dark:text-slate-100">{row.name}</div>
                          <div className="truncate text-xs text-slate-500">
                            {[row.employee_code, row.department_name].filter(Boolean).join(" · ") || "—"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${style.chip}`}
                        >
                          <Icon icon={style.icon} />
                          {state === "late" && r ? `Late by ${duration(r.late_minutes)}` : style.label}
                        </span>
                        {r && r.early_leave_minutes > 0 && (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                            Left {duration(r.early_leave_minutes)} early
                          </span>
                        )}
                        {r && r.overtime_minutes > 0 && (
                          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                            +{duration(r.overtime_minutes)} overtime
                          </span>
                        )}
                        {row.leave && (
                          <Hint label={`Approved leave ${row.leave.leave_no}`}>
                            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                              {leaveLabel(row.leave)}
                            </span>
                          </Hint>
                        )}
                        {r?.source === "self" && (
                          <Hint label="Checked in themselves">
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800">
                              <Icon icon="tabler:fingerprint" />
                            </span>
                          </Hint>
                        )}
                        {r?.remarks && (
                          <Hint label={r.remarks}>
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800">
                              <Icon icon="tabler:message-2" />
                            </span>
                          </Hint>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums text-slate-700 dark:text-slate-300">{clock(r?.check_in ?? null)}</td>
                    <td className="py-2.5 pr-3 tabular-nums text-slate-700 dark:text-slate-300">
                      {r && r.check_in && !r.check_out ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                          Still here
                        </span>
                      ) : (
                        clock(r?.check_out ?? null)
                      )}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {r?.check_out ? duration(r.worked_minutes) : "—"}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {!r && canPick && (
                          <>
                            {state === "on_leave" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onQuick([row.id], "leave")}
                                className="h-8 rounded-lg bg-sky-50 px-2.5 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-200 hover:bg-sky-100 disabled:opacity-50 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900"
                              >
                                Confirm leave
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void onQuick([row.id], "present")}
                                  className="h-8 rounded-lg bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
                                >
                                  Present
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void onQuick([row.id], "absent")}
                                  className="h-8 rounded-lg bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-200 hover:bg-rose-100 disabled:opacity-50 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900"
                                >
                                  Absent
                                </button>
                              </>
                            )}
                            <Hint label="More options (times, half day, note)">
                              <button
                                type="button"
                                onClick={() => onMark(row)}
                                aria-label="More options"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800"
                              >
                                <Icon icon="tabler:dots" className="text-lg" />
                              </button>
                            </Hint>
                          </>
                        )}
                        {!r && future && canCreate && (
                          <button
                            type="button"
                            onClick={() => onMark(row, row.leave ? "leave" : "holiday")}
                            className="h-8 rounded-lg px-2.5 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800"
                          >
                            Plan leave / holiday
                          </button>
                        )}
                        {r && canEdit && (
                          <Hint label="Change">
                            <button
                              type="button"
                              onClick={() => onEdit(r)}
                              aria-label="Change"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800"
                            >
                              <Icon icon="tabler:pencil" className="text-lg" />
                            </button>
                          </Hint>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
