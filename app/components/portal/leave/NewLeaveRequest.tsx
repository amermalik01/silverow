// app/components/portal/leave/NewLeaveRequest.tsx
// Quick form for whole days off. Half days, hours and proof files are in the full form ("More options").

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import { inputClass, primaryButtonClass, secondaryButtonClass, selectClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { DatePicker } from "@/components/ui/date-picker";
import { computeLeave, formatLeaveDays } from "@/lib/hr/leave-days";
import type { LeaveBalance, LeaveOptions, LeaveRequest } from "@/types/hr/leave";

import { PortalCard } from "../PortalCard";

const REASON_MAX = 250;
const labelClass = "block min-w-0 space-y-1 text-xs font-semibold text-slate-800 dark:text-slate-200";
const required = <span className="text-rose-600">*</span>;

export default function NewLeaveRequest({
  options,
  balances,
  balanceYear,
  onSent,
  onMoreOptions,
}: {
  options: LeaveOptions;
  balances: LeaveBalance[];
  /** The year the balances are for; other years are checked when sending. */
  balanceYear: number;
  onSent: () => void;
  onMoreOptions: () => void;
}) {
  const [typeId, setTypeId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const picked = Boolean(start && end);
  const days = picked
    ? computeLeave(
        { start_date: start, end_date: end, duration_type: "full", start_time: null, end_time: null, counted_off_days: [] },
        options.settings,
      ).days
    : 0;
  const remaining = start.startsWith(String(balanceYear))
    ? (balances.find((b) => b.leave_type_id === typeId)?.remaining ?? null)
    : null;
  const overBalance = remaining !== null && days > remaining;
  const problem =
    error ||
    (picked && days === 0 ? "Those dates are all days off, so there's nothing to book." : "") ||
    (overBalance ? `Only ${formatLeaveDays(Math.max(remaining, 0))} left for this kind of leave.` : "");

  const clear = () => {
    setTypeId("");
    setStart("");
    setEnd("");
    setReason("");
    setError("");
  };

  const submit = async () => {
    if (!typeId) return setError("Choose the kind of leave.");
    if (!picked) return setError("Pick the first and last day of the leave.");
    if (days === 0 || overBalance) return;

    setError("");
    setSending(true);
    try {
      await sendJson<LeaveRequest>("/api/me/leaves", "POST", {
        employee_id: options.myEmployeeId,
        leave_type_id: typeId,
        start_date: start,
        end_date: end,
        duration_type: "full",
        start_time: null,
        end_time: null,
        counted_off_days: [],
        reason,
      });
      toast.success("Leave request sent for approval");
      clear();
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the leave request");
    } finally {
      setSending(false);
    }
  };

  return (
    <PortalCard
      icon="tabler:file-plus"
      title="New Leave Request"
      actions={
        <button type="button" onClick={onMoreOptions} className="text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
          Half day, hours or proof
        </button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,0.7fr)]">
          <label className={labelClass}>
            Leave Type {required}
            <select
              value={typeId}
              onChange={(e) => {
                setTypeId(e.target.value);
                setError("");
              }}
              className={selectClass}
            >
              <option value="">Choose…</option>
              {options.leaveTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Start Date {required}
            <DatePicker
              value={start ? parseISO(start) : undefined}
              onChange={(date) => {
                const value = date ? format(date, "yyyy-MM-dd") : "";
                setStart(value);
                setError("");
                if (value && (!end || end < value)) setEnd(value);
              }}
              placeholder="Pick a date"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            End Date {required}
            <DatePicker
              value={end ? parseISO(end) : undefined}
              onChange={(date) => {
                setEnd(date ? format(date, "yyyy-MM-dd") : "");
                setError("");
              }}
              minDate={start ? parseISO(start) : undefined}
              placeholder="Pick a date"
              className={inputClass}
            />
          </label>
          <div className={labelClass}>
            Duration
            <output
              title="Days off such as weekends aren't counted"
              className="flex h-10 items-center rounded-lg bg-slate-100 px-3 text-sm font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              {picked ? formatLeaveDays(days) : "—"}
            </output>
          </div>
        </div>

        <label className={labelClass}>
          Reason <span className="font-normal text-slate-500">(optional)</span>
          <span className="relative block">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={REASON_MAX}
              placeholder="e.g. Family holiday"
              className={`${inputClass} block h-auto pb-6 pt-2 font-normal`}
            />
            <span className="pointer-events-none absolute bottom-1.5 right-3 text-[11px] font-normal tabular-nums text-slate-500">
              {reason.length} / {REASON_MAX}
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {problem && (
            <p role="alert" className="mr-auto flex items-center gap-1.5 text-sm text-rose-600">
              <Icon icon="tabler:alert-circle" className="shrink-0" />
              {problem}
            </p>
          )}
          <button type="button" disabled={sending} onClick={clear} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="submit" disabled={sending} className={primaryButtonClass}>
            {sending && <Icon icon="tabler:loader-2" className="animate-spin" />}
            Submit Request
          </button>
        </div>
      </form>
    </PortalCard>
  );
}
