// app/components/hr/leaves/LeaveDecisionDialog.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { format, parseISO } from "date-fns";

import { formatLeaveDays } from "@/lib/hr/leave-days";
import type { LeaveRequest, LeaveSettings } from "@/types/hr/leave";

import { COLOR_STYLES, formatLeaveRange, inputClass, leaveDetail, secondaryButtonClass } from "./leaveUi";

export type LeaveDecision = "approve" | "reject" | "cancel";

const COPY: Record<
  LeaveDecision,
  { title: string; button: string; icon: string; buttonClass: string; notePlaceholder: string; done: string }
> = {
  approve: {
    title: "Approve this leave?",
    button: "Approve",
    icon: "tabler:circle-check",
    buttonClass: "bg-emerald-800 hover:bg-emerald-900",
    notePlaceholder: "Optional message, e.g. Enjoy your break!",
    done: "Leave approved",
  },
  reject: {
    title: "Reject this leave?",
    button: "Reject",
    icon: "tabler:circle-x",
    buttonClass: "bg-rose-600 hover:bg-rose-700",
    notePlaceholder: "Let them know why, e.g. Too many people off that week",
    done: "Leave rejected",
  },
  cancel: {
    title: "Cancel this approved leave?",
    button: "Cancel leave",
    icon: "tabler:ban",
    buttonClass: "bg-slate-700 hover:bg-slate-800",
    notePlaceholder: "Optional reason for cancelling",
    done: "Leave cancelled and days given back",
  },
};

/** Days the person was marked present that this leave covers (from the server, when approving). */
type AttendanceClash = { date: string; attendance_no: string; status: "present" | "half_day" };

type Props = {
  request: LeaveRequest | null;
  settings: LeaveSettings;
  decision: LeaveDecision;
  onClose: () => void;
  onDone: () => void;
};

export default function LeaveDecisionDialog({ request, settings, decision, onClose, onDone }: Props) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [clash, setClash] = useState<AttendanceClash[] | null>(null);
  const copy = COPY[decision];

  if (!request) return null;

  const submit = async () => {
    setSaving(true);
    setError("");

    try {
      const res = await fetch(`/api/hr/leaves/${request.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: decision, note, convert_attendance: clash !== null }),
      });
      const json: { error?: string; code?: string; attendance?: AttendanceClash[] } = await res.json();

      if (!res.ok) {
        // They came in on some of these days: show which, and ask again before changing them.
        if (json.code === "attendance_clash" && json.attendance) {
          setClash(json.attendance);
          return;
        }
        throw new Error(json.error ?? "Could not update the leave request");
      }

      toast.success(
        clash ? `${copy.done}. ${clash.length} attendance ${clash.length === 1 ? "day" : "days"} changed to on leave` : copy.done,
      );
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the leave request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon={copy.icon} className="text-2xl" />
          {copy.title}
        </DialogTitle>
        <DialogDescription className="sr-only">{copy.title}</DialogDescription>

        <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
          <div className="font-semibold text-slate-900 dark:text-slate-100">{request.employee_name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${COLOR_STYLES[request.leave_type_color].chip}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${COLOR_STYLES[request.leave_type_color].dot}`} />
              {request.leave_type_name}
            </span>
            <span>{formatLeaveRange(request.start_date, request.end_date)}</span>
            <span className="font-semibold">· {formatLeaveDays(request.total_days)}</span>
          </div>
          {leaveDetail(request, settings) && (
            <div className="mt-1 text-xs font-medium text-sky-800 dark:text-sky-300">{leaveDetail(request, settings)}</div>
          )}
          {request.reason && <p className="mt-2 text-xs italic text-slate-500">“{request.reason}”</p>}
        </div>

        {request.attachment_count > 0 && (
          <AttachmentLinks module="leave" recordId={request.id} title="Proof attached" />
        )}

        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder={copy.notePlaceholder}
          className={`${inputClass} h-auto py-2`}
        />

        {clash && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="flex items-start gap-1.5 font-semibold">
              <Icon icon="tabler:alert-triangle" className="mt-0.5 shrink-0 text-base" />
              {request.employee_name} was marked present on {clash.length === 1 ? "this day" : "these days"}
            </p>
            <ul className="mt-1.5 space-y-0.5 pl-6 text-xs">
              {clash.map((c) => (
                <li key={c.attendance_no}>
                  {format(parseISO(c.date), "EEE d MMM yyyy")} · {c.status === "half_day" ? "Half day" : "Present"} (
                  {c.attendance_no})
                </li>
              ))}
            </ul>
            <p className="mt-1.5 pl-6 text-xs">
              Approving will change {clash.length === 1 ? "it" : "them"} to <b>On leave</b> in Attendance.
            </p>
          </div>
        )}

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Go back
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50 ${copy.buttonClass}`}
          >
            <Icon icon={saving ? "tabler:loader-2" : copy.icon} className={saving ? "animate-spin" : ""} />
            {clash ? "Approve and mark as on leave" : copy.button}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
