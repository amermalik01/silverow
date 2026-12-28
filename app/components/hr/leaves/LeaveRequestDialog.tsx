// app/components/hr/leaves/LeaveRequestDialog.tsx

"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import AttachmentPicker, { useAttachmentUpload } from "@/app/components/shared/AttachmentPicker";
import AttachmentsTab from "@/app/components/shared/AttachmentsTab";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DEFAULT_LEAVE_SETTINGS,
  computeLeave,
  formatClock,
  formatLeaveDays,
  formatMinutes,
  isWorkingDay,
  leaveWindow,
  minutesToTime,
  offDaysBetween,
  timeSlots,
  type LeavePeriod,
} from "@/lib/hr/leave-days";
import type { EmployeeLeaveBalance, LeaveDuration, LeaveOptions, LeaveRequest } from "@/types/hr/leave";

import {
  COLOR_STYLES,
  initials,
  inputClass,
  selectClass,
  primaryButtonClass,
  secondaryButtonClass,
  sendJson,
} from "./leaveUi";

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  options: LeaveOptions | undefined;
  balances: EmployeeLeaveBalance[];
  /** Existing request to change; null to create one. */
  editing: LeaveRequest | null;
  /** Where requests are saved. My Profile uses the self-service API. */
  apiBase?: string;
};

type OffDayMode = "none" | "all" | "pick";

const DURATION_CHOICES: { value: LeaveDuration | "half"; label: string; hint: string; icon: string }[] = [
  { value: "full", label: "Full day(s)", hint: "One or more whole days", icon: "tabler:calendar-event" },
  { value: "half", label: "Half day", hint: "First or second half", icon: "tabler:circle-half-2" },
  { value: "hours", label: "A few hours", hint: "Short leave", icon: "tabler:clock-hour-3" },
];

function ChoiceButton({
  active,
  onClick,
  children,
  className = "",
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg border text-left transition ${
        active
          ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600 dark:bg-emerald-950/30"
          : "border-slate-200 hover:border-emerald-400 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
      } ${className}`}
    >
      {children}
    </button>
  );
}

function StepTitle({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="mb-2 flex items-baseline gap-2">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-800 text-[11px] font-bold text-white">
        {n}
      </span>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </div>
  );
}

export default function LeaveRequestDialog({
  open,
  onClose,
  onSaved,
  options,
  balances,
  editing,
  apiBase = "/api/hr/leaves",
}: Props) {
  const employees = options?.employees ?? [];
  const leaveTypes = options?.leaveTypes ?? [];

  const defaultEmployee =
    editing?.employee_id ??
    (options?.myEmployeeId && employees.some((e) => e.id === options.myEmployeeId)
      ? options.myEmployeeId
      : employees.length === 1
        ? employees[0].id
        : "");

  const [employeeId, setEmployeeId] = useState(defaultEmployee);
  const [typeId, setTypeId] = useState(editing?.leave_type_id ?? "");
  const [startDate, setStartDate] = useState(editing?.start_date ?? "");
  const [endDate, setEndDate] = useState(editing?.end_date ?? "");
  const settings = options?.settings ?? DEFAULT_LEAVE_SETTINGS;
  const [duration, setDuration] = useState<LeaveDuration>(editing?.duration_type ?? "full");
  const [startTime, setStartTime] = useState(editing?.start_time ?? "");
  const [endTime, setEndTime] = useState(editing?.end_time ?? "");
  const [offDayMode, setOffDayMode] = useState<OffDayMode>(() => {
    if (!editing?.counted_off_days.length) return "none";
    const all = offDaysBetween(editing.start_date, editing.end_date, settings);
    return all.every((d) => editing.counted_off_days.includes(d)) ? "all" : "pick";
  });
  const [pickedOffDays, setPickedOffDays] = useState<string[]>(editing?.counted_off_days ?? []);
  const [reason, setReason] = useState(editing?.reason ?? "");
  const [proof, setProof] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { upload } = useAttachmentUpload();

  const isFull = duration === "full";
  const lastDate = isFull ? endDate : startDate;
  const offDays = isFull && startDate && endDate ? offDaysBetween(startDate, endDate, settings) : [];
  const countedOffDays =
    offDayMode === "all" ? offDays : offDayMode === "pick" ? pickedOffDays.filter((d) => offDays.includes(d)) : [];

  const period: LeavePeriod = {
    start_date: startDate,
    end_date: lastDate,
    duration_type: duration,
    start_time: duration === "hours" ? startTime || null : null,
    end_time: duration === "hours" ? endTime || null : null,
    counted_off_days: countedOffDays,
  };

  const ready = Boolean(startDate && lastDate) && (duration !== "hours" || Boolean(startTime && endTime));
  const { days, minutes } = ready ? computeLeave(period, settings) : { days: 0, minutes: 0 };
  const dayOff = !isFull && Boolean(startDate) && !isWorkingDay(startDate, settings);

  const halfWindows = {
    first_half: leaveWindow({ ...period, duration_type: "first_half" }, settings),
    second_half: leaveWindow({ ...period, duration_type: "second_half" }, settings),
  };
  const windowLabel = (w: [number, number] | null) =>
    w ? `${formatClock(minutesToTime(w[0]))} – ${formatClock(minutesToTime(w[1]))}` : "";

  const slots = timeSlots(settings.work_start, settings.work_end, 30);

  /* Days still available per type, giving back this request's own days when changing it. */
  const remainingFor = useMemo(() => {
    const map = new Map<string, number | null>();
    const employeeBalances = balances.find((b) => b.employee_id === employeeId)?.balances ?? [];

    for (const b of employeeBalances) {
      let remaining = b.remaining;
      if (
        remaining !== null &&
        editing &&
        editing.status === "pending" &&
        editing.employee_id === employeeId &&
        editing.leave_type_id === b.leave_type_id
      ) {
        remaining += editing.total_days;
      }
      map.set(b.leave_type_id, remaining);
    }

    return map;
  }, [balances, editing, employeeId]);

  const selectedType = leaveTypes.find((t) => t.id === typeId);
  const remaining = typeId ? remainingFor.get(typeId) : undefined;
  const overBalance = remaining !== undefined && remaining !== null && days > remaining;

  const isSelfOnly = employees.length === 1 && employees[0].id === options?.myEmployeeId;

  const submit = async () => {
    setError("");

    if (!employeeId) return setError("Choose who the leave is for.");
    if (!typeId) return setError("Choose the kind of leave.");
    if (!startDate || !lastDate) {
      return setError(isFull ? "Pick the first and last day of the leave." : "Pick the day of the leave.");
    }
    if (duration === "hours" && (!startTime || !endTime)) return setError("Pick when the short leave starts and ends.");
    if (days === 0) return setError(isFull ? "Those dates are all days off, so there's nothing to book." : "That date is a day off.");

    setSaving(true);

    try {
      const payload = {
        employee_id: employeeId,
        leave_type_id: typeId,
        start_date: startDate,
        end_date: lastDate,
        duration_type: duration,
        start_time: period.start_time,
        end_time: period.end_time,
        counted_off_days: countedOffDays,
        reason,
      };

      const saved = editing
        ? await sendJson<LeaveRequest>(`${apiBase}/${editing.id}`, "PUT", payload)
        : await sendJson<LeaveRequest>(apiBase, "POST", payload);

      let uploadFailed = false;
      if (proof.length) {
        try {
          await upload("leave", saved.id, proof);
        } catch {
          uploadFailed = true;
        }
      }

      if (uploadFailed) {
        toast.warning(
          `${editing ? "Leave request updated" : "Leave request sent"}, but the proof didn't upload. Open the request to add it again.`,
        );
      } else {
        const files = proof.length ? ` with ${proof.length} file${proof.length === 1 ? "" : "s"}` : "";
        toast.success(editing ? `Leave request updated${files}` : `Leave request sent for approval${files}`);
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the leave request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl gap-0 overflow-y-auto p-0">
        <div className="border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-white px-6 py-4 dark:border-slate-800 dark:from-emerald-950/40 dark:to-transparent">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:calendar-plus" className="text-2xl text-emerald-700" />
            {editing ? `Change leave request ${editing.leave_no}` : "Request leave"}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-slate-500">
            Fill in the steps below. Days off aren&apos;t counted unless you choose to.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 py-5">
          {/* 1. WHO */}
          <section>
            <StepTitle n={1} title="Who is the leave for?" />
            {isSelfOnly ? (
              <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 dark:border-emerald-900 dark:bg-emerald-950/30">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-800 text-xs font-bold text-white">
                  {initials(employees[0].name)}
                </span>
                <div className="text-sm">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{employees[0].name} (you)</div>
                  <div className="text-xs text-slate-500">{employees[0].employee_code}</div>
                </div>
              </div>
            ) : (
              <select
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className={selectClass}
              >
                <option value="">Choose an employee…</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {e.employee_code}
                    {e.department_name ? ` · ${e.department_name}` : ""}
                    {e.id === options?.myEmployeeId ? " (you)" : ""}
                  </option>
                ))}
              </select>
            )}
            {employees.length === 0 && (
              <p className="mt-1.5 text-xs text-rose-600">
                There is nobody you can book leave for. Ask an admin to link your login to your employee record.
              </p>
            )}
          </section>

          {/* 2. TYPE */}
          <section>
            <StepTitle n={2} title="What kind of leave?" hint={employeeId ? "Days left this year shown on each" : undefined} />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {leaveTypes.map((t) => {
                const left = employeeId ? remainingFor.get(t.id) : undefined;
                const active = typeId === t.id;

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTypeId(t.id)}
                    className={`flex items-start gap-3 rounded-lg border p-3 text-left transition ${
                      active
                        ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600 dark:bg-emerald-950/30"
                        : "border-slate-200 hover:border-emerald-400 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${COLOR_STYLES[t.color].dot}`} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.name}</span>
                        {active && <Icon icon="tabler:circle-check-filled" className="text-lg text-emerald-700" />}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {left === undefined
                          ? t.uses_entitlement
                            ? "Their entitled holidays"
                            : t.days_allowed > 0
                            ? `${t.days_allowed} days a year`
                            : "Taken as needed"
                          : left === null
                            ? "Taken as needed"
                            : left <= 0
                              ? "None left this year"
                              : `${formatLeaveDays(left)} left`}
                        {!t.is_paid && " · Unpaid"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. WHEN */}
          <section>
            <StepTitle n={3} title="When?" />

            <div className="mb-3 grid grid-cols-3 gap-2">
              {DURATION_CHOICES.map((c) => {
                const active = c.value === "half" ? duration === "first_half" || duration === "second_half" : duration === c.value;

                return (
                  <ChoiceButton
                    key={c.value}
                    active={active}
                    onClick={() => {
                      if (c.value === "half") {
                        if (!active) setDuration("first_half");
                      } else {
                        setDuration(c.value);
                      }
                      if (c.value === "hours" && !startTime) {
                        setStartTime(settings.work_start);
                        setEndTime(slots[Math.min(2, slots.length - 1)] ?? settings.work_end);
                      }
                    }}
                    className="flex flex-col items-center gap-1 px-2 py-3 text-center"
                  >
                    <Icon icon={c.icon} className={`text-2xl ${active ? "text-emerald-700" : "text-slate-400"}`} />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.label}</span>
                    <span className="hidden text-[11px] text-slate-500 sm:block">{c.hint}</span>
                  </ChoiceButton>
                );
              })}
            </div>

            {isFull ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  First day off
                  <DatePicker
                    value={startDate ? parseISO(startDate) : undefined}
                    onChange={(date) => {
                      const value = date ? format(date, "yyyy-MM-dd") : "";
                      setStartDate(value);
                      if (value && (!endDate || endDate < value)) setEndDate(value);
                    }}
                    placeholder="Pick a date"
                    className={inputClass}
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Last day off
                  <DatePicker
                    value={endDate ? parseISO(endDate) : undefined}
                    onChange={(date) => setEndDate(date ? format(date, "yyyy-MM-dd") : "")}
                    minDate={startDate ? parseISO(startDate) : undefined}
                    placeholder="Pick a date"
                    className={inputClass}
                  />
                </label>
              </div>
            ) : (
              <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Which day?
                <DatePicker
                  value={startDate ? parseISO(startDate) : undefined}
                  onChange={(date) => {
                    const value = date ? format(date, "yyyy-MM-dd") : "";
                    setStartDate(value);
                    setEndDate(value);
                  }}
                  placeholder="Pick a date"
                  className={inputClass}
                />
              </label>
            )}

            {(duration === "first_half" || duration === "second_half") && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(["first_half", "second_half"] as const).map((half) => (
                  <ChoiceButton
                    key={half}
                    active={duration === half}
                    onClick={() => setDuration(half)}
                    className="flex items-center gap-3 px-3 py-2.5"
                  >
                    <Icon
                      icon={half === "first_half" ? "tabler:sunrise" : "tabler:sunset-2"}
                      className={`text-xl ${duration === half ? "text-emerald-700" : "text-slate-400"}`}
                    />
                    <span>
                      <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {half === "first_half" ? "First half" : "Second half"}
                      </span>
                      <span className="block text-xs text-slate-500">{windowLabel(halfWindows[half])}</span>
                    </span>
                  </ChoiceButton>
                ))}
              </div>
            )}

            {duration === "hours" && (
              <div className="mt-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    From
                    <select
                      value={startTime}
                      onChange={(e) => {
                        setStartTime(e.target.value);
                        if (endTime && endTime <= e.target.value) {
                          setEndTime(slots[slots.indexOf(e.target.value) + 1] ?? "");
                        }
                      }}
                      className={selectClass}
                    >
                      {slots.slice(0, -1).map((t) => (
                        <option key={t} value={t}>
                          {formatClock(t)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    Until
                    <select value={endTime} onChange={(e) => setEndTime(e.target.value)} className={selectClass}>
                      {slots
                        .filter((t) => t > startTime)
                        .map((t) => (
                          <option key={t} value={t}>
                            {formatClock(t)}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Working hours are {formatClock(settings.work_start)} – {formatClock(settings.work_end)}.
                </p>
              </div>
            )}

            {offDays.length > 0 && (
              <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-900 dark:bg-sky-950/30">
                <p className="flex items-start gap-2 text-sm text-slate-800 dark:text-slate-200">
                  <Icon icon="tabler:calendar-off" className="mt-0.5 shrink-0 text-lg text-sky-700" />
                  <span>
                    {offDays.length === 1
                      ? `${format(parseISO(offDays[0]), "EEEE d MMM")} is a day off (weekend).`
                      : `These dates include ${offDays.length} days off (weekends).`}{" "}
                    Should {offDays.length === 1 ? "it" : "they"} count as leave?
                  </span>
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(
                    [
                      { value: "none", label: offDays.length === 1 ? "No, skip it" : "No, skip them" },
                      { value: "all", label: offDays.length === 1 ? "Yes, count it" : `Yes, count all ${offDays.length}` },
                      ...(offDays.length > 1 ? [{ value: "pick", label: "Let me choose" }] : []),
                    ] as { value: OffDayMode; label: string }[]
                  ).map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => {
                        setOffDayMode(o.value);
                        if (o.value === "pick" && pickedOffDays.length === 0) setPickedOffDays([]);
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        offDayMode === o.value
                          ? "bg-emerald-800 text-white"
                          : "bg-white text-slate-700 ring-1 ring-slate-300 hover:ring-emerald-500 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {offDayMode === "pick" && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {offDays.map((d) => {
                      const on = pickedOffDays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            setPickedOffDays((list) => (on ? list.filter((x) => x !== d) : [...list, d]))
                          }
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            on
                              ? "border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                              : "border-slate-200 bg-white text-slate-600 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          }`}
                        >
                          <Icon icon={on ? "tabler:square-check-filled" : "tabler:square"} className="text-sm" />
                          {format(parseISO(d), "EEE d MMM")}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {ready && (
              <div
                className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm ${
                  days === 0 || overBalance
                    ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                    : "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                }`}
              >
                <Icon
                  icon={days === 0 || overBalance ? "tabler:alert-triangle" : "tabler:calendar-check"}
                  className="mt-0.5 shrink-0 text-lg"
                />
                <span>
                  {days === 0 ? (
                    dayOff ? (
                      "That date is a day off, so there's nothing to book."
                    ) : (
                      "Those dates are all days off, so there's nothing to book."
                    )
                  ) : (
                    <>
                      That&apos;s{" "}
                      <strong>
                        {duration === "hours"
                          ? `${formatMinutes(minutes)} (${formatLeaveDays(days)})`
                          : duration === "full"
                            ? formatLeaveDays(days)
                            : "half a day"}
                      </strong>{" "}
                      off work.
                      {selectedType && remaining !== undefined && remaining !== null && (
                        <>
                          {" "}
                          {overBalance
                            ? `Only ${formatLeaveDays(Math.max(remaining, 0))} of ${selectedType.name} left, so this can't be booked.`
                            : `${formatLeaveDays(remaining - days)} of ${selectedType.name} will be left after this.`}
                        </>
                      )}
                    </>
                  )}
                </span>
              </div>
            )}
          </section>

          {/* 4. NOTE */}
          <section>
            <StepTitle n={4} title="Anything to add?" hint="Optional" />
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="e.g. Family holiday, doctor's appointment…"
              className={`${inputClass} h-auto py-2`}
            />
          </section>

          {/* 5. PROOF */}
          <section>
            <StepTitle n={5} title="Proof" hint="Optional · e.g. a sick note or a document for compensatory leave" />
            {editing && (
              <div className="mb-3">
                <AttachmentsTab
                  module="leave"
                  recordId={editing.id}
                  readonly
                  showFolders={false}
                  title="Already attached"
                  emptyText="Nothing attached yet."
                />
              </div>
            )}
            <AttachmentPicker files={proof} onChange={setProof} disabled={saving} />
          </section>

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
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving || overBalance || employees.length === 0}
            className={primaryButtonClass}
          >
            <Icon icon={saving ? "tabler:loader-2" : "tabler:send"} className={saving ? "animate-spin" : ""} />
            {saving ? "Saving…" : editing ? "Save changes" : "Send request"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
