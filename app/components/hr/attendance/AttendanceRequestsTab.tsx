// app/components/hr/attendance/AttendanceRequestsTab.tsx
// Change requests people sent about their attendance. HR approves (the day is updated) or rejects.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import { describeRequest } from "@/app/components/profile/MyDayDialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatClock } from "@/lib/hr/leave-days";
import type { AttendanceChangeRequest, AttendanceRecord } from "@/types/hr/attendance";

import { STATUS_STYLES, initials, inputClass, primaryButtonClass, secondaryButtonClass, sendJson } from "../leaves/leaveUi";
import { STATE_STYLES } from "./attendanceUi";

type Props = {
  rows: AttendanceChangeRequest[] | undefined;
  loading: boolean;
  error: string | null;
  canApprove: boolean;
  myEmployeeId: string | null;
  isAdmin: boolean;
  onDecided: () => void;
};

type Decision = { row: AttendanceChangeRequest; action: "approve" | "reject" };

function showedLabel(r: AttendanceChangeRequest): string {
  if (!r.original_status) return "Nothing recorded";
  const label = STATE_STYLES[r.original_status].label;
  if (!r.original_check_in) return label;
  return `${label}, ${formatClock(r.original_check_in)} – ${r.original_check_out ? formatClock(r.original_check_out) : "no check-out"}`;
}

function DecisionDialog({ decision, onClose, onDone }: { decision: Decision; onClose: () => void; onDone: () => void }) {
  const { row, action } = decision;
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const approve = action === "approve";

  const submit = async () => {
    setSaving(true);
    setProblem("");
    try {
      await sendJson<{ request: AttendanceChangeRequest; record: AttendanceRecord | null }>(
        `/api/hr/attendance/requests/${row.id}/decision`,
        "POST",
        { action, note },
      );
      toast.success(
        approve
          ? `Approved. ${row.employee_name}'s ${format(parseISO(row.attendance_date), "d MMM")} is updated.`
          : `Rejected ${row.request_no}`,
      );
      onDone();
      onClose();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not save the decision");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon={approve ? "tabler:circle-check" : "tabler:circle-x"} className={`text-2xl ${approve ? "text-emerald-700" : "text-rose-600"}`} />
          {approve ? "Approve this change?" : "Reject this change?"}
        </DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          {row.employee_name} · {format(parseISO(row.attendance_date), "EEEE d MMMM yyyy")} · {row.request_no}
        </DialogDescription>

        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Shows now</div>
            <div className="mt-1 font-semibold text-slate-800 dark:text-slate-200">{showedLabel(row)}</div>
          </div>
          <div className="rounded-lg border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
            <div className="text-[11px] font-medium uppercase tracking-wide text-emerald-800 dark:text-emerald-300">They say</div>
            <div className="mt-1 font-semibold text-emerald-950 dark:text-emerald-100">{describeRequest(row)}</div>
          </div>
        </div>
        <p className="text-sm italic text-slate-600 dark:text-slate-400">“{row.reason}”</p>

        {approve && (
          <p className="flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
            <Icon icon="tabler:info-circle" className="mt-0.5 shrink-0 text-base" />
            Their attendance for this day will be changed to these times. Late, worked and overtime are worked out again.
          </p>
        )}

        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder={approve ? "Optional note for them" : "Tell them why (optional)"}
          className={`${inputClass} h-auto py-2`}
        />

        {problem && (
          <p className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
            <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0" />
            {problem}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className={secondaryButtonClass}>
            Go back
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className={
              approve
                ? primaryButtonClass
                : "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            }
          >
            <Icon icon={saving ? "tabler:loader-2" : approve ? "tabler:check" : "tabler:x"} className={saving ? "animate-spin" : ""} />
            {approve ? "Approve and update" : "Reject"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AttendanceRequestsTab({ rows, loading, error, canApprove, myEmployeeId, isAdmin, onDecided }: Props) {
  const [show, setShow] = useState<"pending" | "all">("pending");
  const [decision, setDecision] = useState<Decision | null>(null);

  const pendingCount = rows?.filter((r) => r.status === "pending").length ?? 0;
  const visible = (rows ?? []).filter((r) => show === "all" || r.status === "pending");

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(
          [
            { key: "pending", label: `Waiting (${pendingCount})` },
            { key: "all", label: `All (${rows?.length ?? 0})` },
          ] as const
        ).map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={() => setShow(o.key)}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              show === o.key
                ? "bg-emerald-800 text-white"
                : "bg-white text-slate-700 ring-1 ring-slate-300 hover:ring-emerald-500 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
            }`}
          >
            {o.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-500">People send these from My Attendance when a day looks wrong.</span>
      </div>

      {error ? (
        <p className="py-8 text-center text-sm text-rose-600">{error}</p>
      ) : loading && !rows ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          <Icon icon="tabler:mood-smile" className="text-4xl text-emerald-600" />
          <p className="text-sm text-slate-500">
            {show === "pending" ? "No corrections waiting. All caught up." : "Nobody has asked for a correction yet."}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {visible.map((r) => {
            const st = STATUS_STYLES[r.status];
            const own = !isAdmin && r.employee_id === myEmployeeId;
            return (
              <li
                key={r.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 lg:flex-row lg:items-center dark:border-slate-700"
              >
                <div className="flex min-w-0 items-center gap-3 lg:w-56">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                    {initials(r.employee_name)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.employee_name}</div>
                    <div className="truncate text-xs text-slate-500">
                      {r.request_no}
                      {r.department_name ? ` · ${r.department_name}` : ""}
                    </div>
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {format(parseISO(r.attendance_date), "EEE d MMM yyyy")}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500 line-through decoration-slate-400">{showedLabel(r)}</span>
                    <Icon icon="tabler:arrow-right" className="text-slate-400" />
                    <span className="font-semibold text-emerald-800 dark:text-emerald-300">{describeRequest(r)}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs italic text-slate-500">“{r.reason}”</div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {r.status === "pending" && canApprove && !own ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setDecision({ row: r, action: "approve" })}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-800 px-2.5 text-xs font-semibold text-white hover:bg-emerald-900"
                      >
                        <Icon icon="tabler:check" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecision({ row: r, action: "reject" })}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                      >
                        <Icon icon="tabler:x" />
                        Reject
                      </button>
                    </>
                  ) : (
                    <div className="text-right">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${st.className}`}>
                        <Icon icon={st.icon} className="text-sm" />
                        {st.label}
                      </span>
                      {r.decided_by_name && r.status !== "pending" && (
                        <div className="mt-1 text-[11px] text-slate-500">
                          by {r.decided_by_name}
                          {r.decided_at ? `, ${format(parseISO(r.decided_at), "d MMM")}` : ""}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {decision && <DecisionDialog decision={decision} onClose={() => setDecision(null)} onDone={onDecided} />}
    </div>
  );
}
