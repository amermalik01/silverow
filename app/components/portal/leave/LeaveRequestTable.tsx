// app/components/portal/leave/LeaveRequestTable.tsx
// My leave requests for a year. A request that is still waiting can be changed or withdrawn.

"use client";

import { Icon } from "@iconify/react";

import { COLOR_STYLES, STATUS_STYLES, formatLeaveRange, leaveDetail } from "@/app/components/hr/leaves/leaveUi";
import type { LeaveRequest, LeaveSettings } from "@/types/hr/leave";

const iconButton = "inline-flex h-8 w-8 items-center justify-center rounded-lg text-base";

export default function LeaveRequestTable({
  requests,
  settings,
  onEdit,
  onWithdraw,
  onOpenProof,
}: {
  requests: LeaveRequest[];
  settings: LeaveSettings;
  onEdit: (request: LeaveRequest) => void;
  onWithdraw: (request: LeaveRequest) => void;
  onOpenProof: (request: LeaveRequest) => void;
}) {
  const anyWaiting = requests.some((r) => r.status === "pending");

  return (
    <div className="max-h-[520px] overflow-auto">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          <tr className="whitespace-nowrap">
            <th className="px-2 py-2.5">Request No.</th>
            <th className="px-2 py-2.5">Leave Type</th>
            <th className="px-2 py-2.5">Dates</th>
            <th className="px-2 py-2.5 text-right">Days</th>
            <th className="px-2 py-2.5">Status</th>
            <th className="px-2 py-2.5">Decided By</th>
            {anyWaiting && <th className="px-2 py-2.5" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 align-top dark:divide-slate-800">
          {requests.map((r) => {
            const status = STATUS_STYLES[r.status];
            const detail = leaveDetail(r, settings);
            return (
              <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="whitespace-nowrap px-2 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                  {r.leave_no}
                  {r.attachment_count > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenProof(r)}
                      className="mt-0.5 flex items-center gap-0.5 text-xs font-medium text-emerald-800 hover:underline dark:text-emerald-300"
                    >
                      <Icon icon="tabler:paperclip" />
                      {r.attachment_count} {r.attachment_count === 1 ? "file" : "files"}
                    </button>
                  )}
                </td>
                <td className="px-2 py-2.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${COLOR_STYLES[r.leave_type_color].dot}`} />
                    {r.leave_type_name}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  {formatLeaveRange(r.start_date, r.end_date)}
                  {detail && <div className="text-xs text-slate-500">{detail}</div>}
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">{r.total_days}</td>
                <td className="px-2 py-2.5">
                  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${status.className}`}>
                    <Icon icon={status.icon} />
                    {r.status === "pending" ? "Pending" : status.label}
                  </span>
                  {r.decision_note && <div className="mt-0.5 max-w-[220px] text-xs italic text-slate-500">“{r.decision_note}”</div>}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">{r.decided_by_name ?? "—"}</td>
                {anyWaiting && (
                  <td className="whitespace-nowrap px-1 py-1.5 text-right">
                    {r.status === "pending" && (
                      <>
                        <button
                          type="button"
                          title="Change request"
                          aria-label={`Change ${r.leave_no}`}
                          onClick={() => onEdit(r)}
                          className={`${iconButton} text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800`}
                        >
                          <Icon icon="tabler:pencil" />
                        </button>
                        <button
                          type="button"
                          title="Withdraw request"
                          aria-label={`Withdraw ${r.leave_no}`}
                          onClick={() => onWithdraw(r)}
                          className={`${iconButton} text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40`}
                        >
                          <Icon icon="tabler:arrow-back-up" />
                        </button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
