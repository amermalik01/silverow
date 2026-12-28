// app/components/hr/attendance/AttendanceRecordsTab.tsx
// One day's attendance, a row per person: filter, mark, mark several at once, or change a record.

"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { TablePagination } from "@/app/components/shared/TablePagination";
import { Hint } from "@/components/ui/hint";
import type { AttendanceDay, AttendanceDayRow, AttendanceRecord, AttendanceStatus } from "@/types/hr/attendance";

import AttendanceFilters, { matchesFilters, type AttendanceFilterValues } from "./AttendanceFilters";
import { STATE_STYLES, clock, dayState, duration, leaveLabel, shiftDate, type DayState } from "./attendanceUi";

const PAGE_SIZE = 10;

type Props = {
  day: AttendanceDay | undefined;
  /** The day being shown; `day` may still be the previous one while loading. */
  date: string;
  today: string;
  loading: boolean;
  error: string | null;
  filters: AttendanceFilterValues;
  canCreate: boolean;
  canEdit: boolean;
  busy: boolean;
  onFilter: (filters: AttendanceFilterValues) => void;
  onDate: (date: string) => void;
  onMark: (row: AttendanceDayRow, status?: AttendanceStatus) => void;
  onQuick: (employeeIds: string[], status: AttendanceStatus) => Promise<boolean>;
  onEdit: (record: AttendanceRecord) => void;
};

const iconButton =
  "flex h-8 w-8 items-center justify-center rounded-lg text-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200";

/** What else there is to know about the day, e.g. "Late by 12m · 30m overtime". */
function notes(row: AttendanceDayRow): string[] {
  const r = row.record;
  return [
    r && r.late_minutes > 0 ? `Late by ${duration(r.late_minutes)}` : null,
    r && r.early_leave_minutes > 0 ? `Left ${duration(r.early_leave_minutes)} early` : null,
    r && r.overtime_minutes > 0 ? `${duration(r.overtime_minutes)} overtime` : null,
    row.leave ? leaveLabel(row.leave) : null,
  ].filter((n): n is string => n !== null);
}

/** The IP address someone clocked in or out from. */
function ClockedFrom({ ip }: { ip: string | null | undefined }) {
  return ip ? (
    <div title="IP address they clocked from" className="text-[11px] text-slate-500">
      IP {ip}
    </div>
  ) : null;
}

export default function AttendanceRecordsTab({
  day,
  date,
  today,
  loading,
  error,
  filters,
  canCreate,
  canEdit,
  busy,
  onFilter,
  onDate,
  onMark,
  onQuick,
  onEdit,
}: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pickedPage, setPickedPage] = useState(1);

  const [lastFilters, setLastFilters] = useState(filters);
  if (lastFilters !== filters) {
    setLastFilters(filters);
    setPickedPage(1);
  }

  const rows = useMemo(
    () =>
      day && day.date === date
        ? day.rows.map((row) => ({ row, state: dayState(row.record, row.leave, day.is_working_day, day.date, today) }))
        : null,
    [day, date, today],
  );

  const future = date > today;
  const markable = (state: DayState) =>
    canCreate && !future && (state === "unmarked" || state === "day_off" || state === "on_leave");

  const visible = (rows ?? []).filter(({ row, state }) => matchesFilters(row, state, filters));
  const page = Math.min(pickedPage, Math.max(1, Math.ceil(visible.length / PAGE_SIZE)));
  const pageRows = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const selectable = visible.filter(({ state }) => markable(state)).map(({ row }) => row.id);
  const chosen = selectable.filter((id) => selected.has(id));
  const pageSelectable = pageRows.filter(({ state }) => markable(state)).map(({ row }) => row.id);
  const pageChosen = pageSelectable.length > 0 && pageSelectable.every((id) => selected.has(id));

  const setPicked = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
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

  const actions = canCreate || canEdit;

  return (
    <div className="p-4">
      <AttendanceFilters rows={day?.rows ?? []} value={filters} onApply={onFilter} />

      {rows && day && !day.is_working_day && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <Icon icon="tabler:moon" className="shrink-0 text-lg" />
          {format(parseISO(date), "EEEE")} is a day off. Only mark people who came in.
        </div>
      )}
      {future && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          <Icon icon="tabler:calendar-time" className="shrink-0 text-lg" />
          This day hasn&apos;t happened yet. You can plan leave or a holiday for it.
        </div>
      )}

      {/* MARK SEVERAL AT ONCE. Always there, so ticking someone doesn't move the rows. */}
      {selectable.length > 0 && (
        <div className="mb-3 flex min-h-[50px] flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-sm dark:border-emerald-900 dark:bg-emerald-950/30">
          <span className="font-semibold text-emerald-900 dark:text-emerald-200">
            {chosen.length > 0 ? `${chosen.length} selected` : "Tick people to mark several at once"}
          </span>
          {chosen.length < selectable.length && (
            <button
              type="button"
              onClick={() => setPicked(selectable, true)}
              className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              Select all {selectable.length} not marked
            </button>
          )}
          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
              <span className="text-xs text-slate-600 dark:text-slate-400">Mark as</span>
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

      {/* TABLE */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-300">
            <tr>
              <th className="w-10 px-3 py-2.5">
                {canCreate && (
                  <input
                    type="checkbox"
                    aria-label="Select everyone on this page who isn't marked"
                    checked={pageChosen}
                    disabled={pageSelectable.length === 0}
                    onChange={() => setPicked(pageSelectable, !pageChosen)}
                    className="block h-4 w-4 accent-emerald-700 disabled:opacity-40"
                  />
                )}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">Employee ID</th>
              <th className="whitespace-nowrap px-3 py-2.5">Employee Name</th>
              <th className="px-3 py-2.5">Department</th>
              <th className="px-1 py-1">
                <div className="flex items-center justify-center gap-0.5 whitespace-nowrap">
                  <button type="button" aria-label="Previous day" title="Previous day" onClick={() => onDate(shiftDate(date, -1))} className={iconButton}>
                    <Icon icon="tabler:chevron-left" className="text-base" />
                  </button>
                  {date === today ? `Today (${format(parseISO(date), "d MMM yyyy")})` : format(parseISO(date), "EEE d MMM yyyy")}
                  <button type="button" aria-label="Next day" title="Next day" onClick={() => onDate(shiftDate(date, 1))} className={iconButton}>
                    <Icon icon="tabler:chevron-right" className="text-base" />
                  </button>
                </div>
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">Check In</th>
              <th className="whitespace-nowrap px-3 py-2.5">Check Out</th>
              <th className="whitespace-nowrap px-3 py-2.5">Work Hours</th>
              <th className="px-3 py-2.5 text-center">Status</th>
              {actions && <th className="px-3 py-2.5 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {pageRows.map(({ row, state }) => {
              const r = row.record;
              const style = STATE_STYLES[state];
              const canPick = markable(state);
              const extra = notes(row);
              return (
                <tr
                  key={row.id}
                  className={
                    canPick && selected.has(row.id)
                      ? "bg-emerald-50/60 dark:bg-emerald-950/20"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }
                >
                  <td className="px-3 py-2">
                    {canCreate && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        title={canPick ? undefined : future ? "This day hasn't happened yet" : "Already marked"}
                        disabled={!canPick}
                        checked={canPick && selected.has(row.id)}
                        onChange={(e) => setPicked([row.id], e.target.checked)}
                        className="block h-4 w-4 accent-emerald-700 disabled:opacity-40"
                      />
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-slate-300">{row.employee_code ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{row.name}</td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{row.department_name ?? "—"}</td>
                  <td className="px-3 py-2">
                    <Icon icon={style.icon} className={`mx-auto text-[22px] ${style.mark}`} aria-label={style.label} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-slate-300">
                    {clock(r?.check_in ?? null)}
                    <ClockedFrom ip={r?.check_in_ip} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-slate-300">
                    {r?.check_in && !r.check_out ? (
                      date === today ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">Still here</span>
                      ) : (
                        <span className="font-medium text-orange-700 dark:text-orange-400">Not recorded</span>
                      )
                    ) : (
                      clock(r?.check_out ?? null)
                    )}
                    <ClockedFrom ip={r?.check_out_ip} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-slate-300">
                    {r?.check_out ? duration(r.worked_minutes) : "—"}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className={`inline-flex min-w-[96px] items-center justify-center rounded-full px-3 py-0.5 text-xs font-semibold ring-1 ring-inset ${style.chip}`}>
                      {state === "on_leave" ? "On leave" : style.label}
                    </span>
                    {(extra.length > 0 || r?.source === "self" || r?.remarks) && (
                      <div className="mx-auto mt-0.5 flex max-w-[200px] items-center justify-center gap-1 text-[11px] text-slate-500">
                        {extra.join(" · ")}
                        {r?.source === "self" && (
                          <Hint label="Checked in themselves">
                            <span tabIndex={0}>
                              <Icon icon="tabler:fingerprint" />
                            </span>
                          </Hint>
                        )}
                        {r?.remarks && (
                          <Hint label={r.remarks}>
                            <span tabIndex={0}>
                              <Icon icon="tabler:message-2" />
                            </span>
                          </Hint>
                        )}
                      </div>
                    )}
                  </td>
                  {actions && (
                    <td className="px-3 py-1.5">
                      <div className="flex items-center justify-end">
                        {canPick && (
                          <>
                            {state === "on_leave" ? (
                              <Hint label="Confirm they're on leave">
                                <button type="button" aria-label={`Confirm ${row.name} is on leave`} disabled={busy} onClick={() => void onQuick([row.id], "leave")} className={iconButton}>
                                  <Icon icon="tabler:clock" className={STATE_STYLES.leave.mark} />
                                </button>
                              </Hint>
                            ) : (
                              <>
                                <Hint label="Mark present">
                                  <button type="button" aria-label={`Mark ${row.name} present`} disabled={busy} onClick={() => void onQuick([row.id], "present")} className={iconButton}>
                                    <Icon icon="tabler:check" className={STATE_STYLES.present.mark} />
                                  </button>
                                </Hint>
                                <Hint label="Mark absent">
                                  <button type="button" aria-label={`Mark ${row.name} absent`} disabled={busy} onClick={() => void onQuick([row.id], "absent")} className={iconButton}>
                                    <Icon icon="tabler:x" className={STATE_STYLES.absent.mark} />
                                  </button>
                                </Hint>
                              </>
                            )}
                            <Hint label="More options (times, half day, note)">
                              <button type="button" aria-label={`More options for ${row.name}`} onClick={() => onMark(row)} className={iconButton}>
                                <Icon icon="tabler:dots" />
                              </button>
                            </Hint>
                          </>
                        )}
                        {!r && future && canCreate && (
                          <Hint label="Plan leave or a holiday">
                            <button type="button" aria-label={`Plan leave or a holiday for ${row.name}`} onClick={() => onMark(row, row.leave ? "leave" : "holiday")} className={iconButton}>
                              <Icon icon="tabler:calendar-plus" />
                            </button>
                          </Hint>
                        )}
                        {r && canEdit && (
                          <Hint label="Change">
                            <button type="button" aria-label={`Change ${row.name}'s attendance`} onClick={() => onEdit(r)} className={iconButton}>
                              <Icon icon="tabler:pencil" />
                            </button>
                          </Hint>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>

        {!rows && loading && (
          <div className="space-y-2 pt-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        )}
      </div>

      {rows && visible.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-14 text-center">
          <Icon icon="tabler:users" className="text-4xl text-slate-300" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {rows.length === 0 ? "No employees to show" : "Nobody matches"}
          </p>
          <p className="text-xs text-slate-500">
            {rows.length === 0 ? "Add active employees first." : "Try another filter or search."}
          </p>
        </div>
      )}

      {visible.length > 0 && (
        <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
          <TablePagination page={page} pageSize={PAGE_SIZE} total={visible.length} noun={visible.length === 1 ? "employee" : "employees"} onChange={setPickedPage} />
        </div>
      )}
    </div>
  );
}
