"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import { COLOR_STYLES, formatLeaveRange, initials, inputClass } from "@/app/components/hr/leaves/leaveUi";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { formatLeaveDays } from "@/lib/hr/leave-days";
import { cn } from "@/lib/utils";
import {
  APPROVAL_DOC_MAP,
  type ApprovalAction,
  type ApprovalRequestDetail,
  type ApprovalStatus,
} from "@/types/approvals";
import type { LeaveColor } from "@/types/hr/leave";

type AttendanceClash = { date: string; attendance_no: string; status: "present" | "half_day" };

export const APPROVAL_STATUS_STYLES: Record<
  ApprovalStatus,
  { label: string; badge: string; icon: string }
> = {
  pending: {
    label: "Pending",
    badge: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    icon: "tabler:clock-hour-4",
  },
  approved: {
    label: "Approved",
    badge: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
    icon: "tabler:circle-check",
  },
  rejected: {
    label: "Rejected",
    badge: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
    icon: "tabler:circle-x",
  },
  cancelled: {
    label: "Cancelled",
    badge: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
    icon: "tabler:ban",
  },
};

const ACTION_STYLE: Record<ApprovalAction, { label: string; icon: string; tone: string }> = {
  submitted: {
    label: "Submitted for approval",
    icon: "tabler:send",
    tone: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-900",
  },
  resubmitted: {
    label: "Resubmitted for approval",
    icon: "tabler:refresh",
    tone: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-900",
  },
  approved: {
    label: "Approved",
    icon: "tabler:circle-check",
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900",
  },
  rejected: {
    label: "Rejected",
    icon: "tabler:circle-x",
    tone: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900",
  },
  cancelled: {
    label: "Cancelled",
    icon: "tabler:ban",
    tone: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  },
  reopened: {
    label: "Reopened for review",
    icon: "tabler:rotate",
    tone: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900",
  },
  rule_updated: {
    label: "Rule updated",
    icon: "tabler:settings",
    tone: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  },
};

const ATTENDANCE_STATUS_LABEL: Record<string, string> = {
  present: "Present",
  absent: "Absent",
  late: "Late",
  half_day: "Half day",
  leave: "On leave",
};

function formatDateTime(value: string): string {
  return format(parseISO(value), "d MMM yyyy, h:mm a");
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

type Props = {
  detail: ApprovalRequestDetail;
  onDecided: (updated: ApprovalRequestDetail) => void;
};

export default function ApprovalDetailPanel({ detail, onDecided }: Props) {
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState("");
  const [clash, setClash] = useState<AttendanceClash[] | null>(null);

  const docMeta = APPROVAL_DOC_MAP[detail.document_type];
  const statusStyle = APPROVAL_STATUS_STYLES[detail.status];
  const doc = detail.document;

  const submitDecision = async (action: "approve" | "reject", convertAttendance = false) => {
    setBusyAction(action);
    setError("");
    try {
      const res = await fetch(`/api/me/approvals/${detail.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          note,
          convert_attendance: convertAttendance,
        }),
      });
      const json: {
        data?: ApprovalRequestDetail;
        error?: string;
        code?: string;
        attendance?: AttendanceClash[];
      } = await res.json();

      if (!res.ok) {
        if (json.code === "attendance_clash" && json.attendance) {
          setClash(json.attendance);
          return;
        }
        throw new Error(json.error ?? "Could not save your decision");
      }

      if (json.data) {
        toast.success(
          action === "approve"
            ? `${detail.record_no} approved`
            : `${detail.record_no} rejected`,
        );
        setNote("");
        setClash(null);
        onDecided(json.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your decision");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
            <Icon icon={docMeta.icon} className="text-xl" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {detail.record_no}
              </span>
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1", statusStyle.badge)}>
                <Icon icon={statusStyle.icon} className="text-xs" />
                {statusStyle.label}
              </span>
            </div>
            <h3 className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              {detail.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {docMeta.label} · Submitted {formatDateTime(detail.created_at)}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-800 text-xs font-bold text-white dark:bg-emerald-600">
            {initials(detail.requester_name || "Employee")}
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {detail.requester_name || "Unknown employee"}
              </span>
              {detail.requester_code && (
                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-700">
                  {detail.requester_code}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {detail.requester_department || "Requested by employee"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400">Approvers:</span>
          {detail.assignees.map((a) => (
            <span
              key={a.employee_id}
              className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
            >
              {a.name}
            </span>
          ))}
        </div>
      </div>

      {doc?.kind === "employee_leave" && (
        <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Leave Type</div>
              <div className="mt-1.5">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1",
                    (COLOR_STYLES[doc.leave_type_color as LeaveColor] ?? COLOR_STYLES.slate).chip,
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      (COLOR_STYLES[doc.leave_type_color as LeaveColor] ?? COLOR_STYLES.slate).dot,
                    )}
                  />
                  {doc.leave_type_name}
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Dates</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                {formatLeaveRange(doc.start_date, doc.end_date)}
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Duration</div>
              <div className="mt-1 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                {formatLeaveDays(doc.total_days)}
              </div>
              {doc.start_time && doc.end_time && (
                <div className="text-[11px] text-slate-500">
                  {doc.start_time} – {doc.end_time}
                </div>
              )}
            </div>
          </div>

          {doc.reason && (
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Reason
              </div>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{doc.reason}</p>
            </div>
          )}

          {doc.attachment_count > 0 && (
            <AttachmentLinks module="leave" recordId={detail.record_id} title="Attached Proof" />
          )}
        </div>
      )}

      {doc?.kind === "employee_expenses" && (
        <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Total</div>
              <div className="mt-1 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                {money(doc.total, doc.currency)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Net / VAT</div>
              <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {money(doc.net, doc.currency)} / {money(doc.vat, doc.currency)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Pay Method</div>
              <div className="mt-1 text-xs font-semibold capitalize text-slate-800 dark:text-slate-200">
                {doc.pay_by.replace(/_/g, " ")}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              <div className="text-[11px] font-medium text-slate-400">Receipts</div>
              <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {doc.receipt_count} attached
              </div>
            </div>
          </div>

          {doc.purpose && (
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Purpose</div>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{doc.purpose}</p>
            </div>
          )}

          {doc.lines.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200/80 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 font-semibold">Merchant</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {doc.lines.map((line) => (
                    <tr key={line.id}>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">
                        {format(parseISO(line.expense_date), "d MMM yyyy")}
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {line.category_name}
                        </span>
                        {line.over_limit && (
                          <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            Over limit
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {line.merchant}
                        {line.details ? ` · ${line.details}` : ""}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900 dark:text-white">
                        {money(line.total, doc.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {doc?.kind === "employee_attendance" && (
        <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Attendance Date: {format(parseISO(doc.attendance_date), "EEEE d MMMM yyyy")}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Current Record
              </div>
              <div className="mt-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                {doc.original_status ? ATTENDANCE_STATUS_LABEL[doc.original_status] ?? doc.original_status : "Not marked"}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {doc.original_check_in || "—"} to {doc.original_check_out || "—"}
              </div>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Requested Change
              </div>
              <div className="mt-1.5 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                {ATTENDANCE_STATUS_LABEL[doc.requested_status] ?? doc.requested_status}
              </div>
              <div className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300">
                {doc.requested_check_in || "—"} to {doc.requested_check_out || "—"}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Reason</div>
            <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{doc.reason}</p>
          </div>
        </div>
      )}

      {detail.status === "pending" && (
        <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-4 dark:border-emerald-900/70 dark:bg-emerald-950/20">
          <label htmlFor={`approval-note-${detail.id}`} className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Decision note (optional)
          </label>
          <textarea
            id={`approval-note-${detail.id}`}
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add context for the employee or audit log…"
            className={`${inputClass} h-auto py-2 text-xs`}
          />

          {clash && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="flex items-start gap-1.5 font-semibold">
                <Icon icon="tabler:alert-triangle" className="mt-0.5 shrink-0 text-sm" />
                This employee was marked present on {clash.length} {clash.length === 1 ? "day" : "days"} in this range:
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-6">
                {clash.map((c) => (
                  <li key={c.attendance_no}>
                    {format(parseISO(c.date), "EEE d MMM yyyy")} · {c.status === "half_day" ? "Half day" : "Present"} ({c.attendance_no})
                  </li>
                ))}
              </ul>
              <p className="mt-1.5">Approving again will update those attendance days to On leave.</p>
            </div>
          )}

          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void submitDecision("reject")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <Icon icon={busyAction === "reject" ? "tabler:loader-2" : "tabler:circle-x"} className={busyAction === "reject" ? "animate-spin" : ""} />
              Reject Request
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void submitDecision("approve", clash !== null)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Icon icon={busyAction === "approve" ? "tabler:loader-2" : "tabler:circle-check"} className={busyAction === "approve" ? "animate-spin" : ""} />
              {clash ? "Approve & Mark On Leave" : "Approve Request"}
            </button>
          </div>
        </div>
      )}

      {detail.status !== "pending" && detail.decided_at && (
        <div
          className={cn(
            "flex items-start gap-3 rounded-xl border p-3.5 text-xs",
            detail.status === "approved"
              ? "border-emerald-200 bg-emerald-50/50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
              : detail.status === "rejected"
                ? "border-rose-200 bg-rose-50/50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
                : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
          )}
        >
          <Icon icon={statusStyle.icon} className="mt-0.5 shrink-0 text-lg" />
          <div>
            <div className="font-semibold">
              {statusStyle.label} by {detail.decided_by_name || "Approver"} on {formatDateTime(detail.decided_at)}
            </div>
            {detail.decision_note && (
              <p className="mt-1 opacity-85">“{detail.decision_note}”</p>
            )}
          </div>
        </div>
      )}

      <div className="space-y-3 pt-1">
        <div className="flex items-center gap-2">
          <Icon icon="tabler:history" className="text-base text-slate-400" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Activity & Audit Log
          </h4>
        </div>

        {detail.activity.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
            No activity recorded yet.
          </p>
        ) : (
          <ol className="relative space-y-3 border-l border-slate-200 pl-5 dark:border-slate-800">
            {detail.activity.map((entry) => {
              const style = ACTION_STYLE[entry.action] ?? ACTION_STYLE.submitted;
              return (
                <li key={entry.id} className="relative">
                  <span
                    className={cn(
                      "absolute -left-[31px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full ring-1",
                      style.tone,
                    )}
                  >
                    <Icon icon={style.icon} className="text-[11px]" />
                  </span>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-950/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {style.label}
                        {entry.actor_name && (
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            {" "}by {entry.actor_name}
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>
                    {entry.note && (
                      <p className="mt-1 text-xs italic text-slate-600 dark:text-slate-300">
                        “{entry.note}”
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
