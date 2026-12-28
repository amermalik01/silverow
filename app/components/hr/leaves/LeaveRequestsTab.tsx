// app/components/hr/leaves/LeaveRequestsTab.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { DEFAULT_LEAVE_SETTINGS, formatLeaveDays } from "@/lib/hr/leave-days";
import type { LeaveOptions, LeaveRequest, LeaveStatus } from "@/types/hr/leave";

import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Hint } from "@/components/ui/hint";
import type { LeaveDecision } from "./LeaveDecisionDialog";
import {
  COLOR_STYLES,
  STATUS_STYLES,
  formatLeaveRange,
  leaveDetail,
  initials,
  inputClass,
  selectClass,
} from "./leaveUi";

export type RequestFilters = {
  status: LeaveStatus | "";
  employeeId: string;
  typeId: string;
  search: string;
};

type Props = {
  rows: LeaveRequest[] | undefined;
  loading: boolean;
  error: string | null;
  filters: RequestFilters;
  onFiltersChange: (filters: RequestFilters) => void;
  options: LeaveOptions | undefined;
  myEmployeeId: string | null;
  canEdit: boolean;
  canApprove: boolean;
  isAdmin: boolean;
  onEdit: (row: LeaveRequest) => void;
  onWithdraw: (row: LeaveRequest) => void;
  onDecide: (row: LeaveRequest, decision: LeaveDecision) => void;
};

const STATUS_TABS: { value: LeaveStatus | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "pending", label: "Waiting" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

function IconButton({
  icon,
  label,
  onClick,
  tone = "slate",
}: {
  icon: string;
  label: string;
  onClick: () => void;
  tone?: "slate" | "rose";
}) {
  return (
    <Hint label={label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
          tone === "rose"
            ? "text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        }`}
      >
        <Icon icon={icon} className="text-lg" />
      </button>
    </Hint>
  );
}

export default function LeaveRequestsTab({
  rows,
  loading,
  error,
  filters,
  onFiltersChange,
  options,
  myEmployeeId,
  canEdit,
  canApprove,
  isAdmin,
  onEdit,
  onWithdraw,
  onDecide,
}: Props) {
  const [searchInput, setSearchInput] = useState(filters.search);
  const [proofFor, setProofFor] = useState<LeaveRequest | null>(null);
  const settings = options?.settings ?? DEFAULT_LEAVE_SETTINGS;
  const set = (patch: Partial<RequestFilters>) =>
    onFiltersChange({ ...filters, ...patch });

  const hasFilters = Boolean(
    filters.status || filters.employeeId || filters.typeId || filters.search,
  );

  return (
    <div>
      {/* FILTERS */}
      <div className="space-y-3 border-b border-slate-100 p-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value || "all"}
                type="button"
                onClick={() => set({ status: tab.value })}
                className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                  filters.status === tab.value
                    ? "bg-white text-emerald-800 shadow-sm dark:bg-slate-900 dark:text-emerald-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                onFiltersChange({
                  status: "",
                  employeeId: "",
                  typeId: "",
                  search: "",
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <Icon icon="tabler:filter-off" className="text-sm" />
              Clear filters
            </button>
          )}
        </div>

        <div
          className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${
            (options?.employees.length ?? 0) > 1
              ? "lg:grid-cols-[minmax(0,1fr)_200px_200px]"
              : "lg:grid-cols-[minmax(0,1fr)_200px]"
          }`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              set({ search: searchInput.trim() });
            }}
            className="relative sm:col-span-2 lg:col-span-1"
          >
            <Icon
              icon="tabler:search"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onBlur={() =>
                searchInput.trim() !== filters.search &&
                set({ search: searchInput.trim() })
              }
              placeholder="Search by name or leave number…"
              className={`${inputClass} pl-9`}
            />
          </form>

          {(options?.employees.length ?? 0) > 1 && (
            <select
              value={filters.employeeId}
              onChange={(e) => set({ employeeId: e.target.value })}
              className={selectClass}
            >
              <option value="">Everyone</option>
              {options?.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={filters.typeId}
            onChange={(e) => set({ typeId: e.target.value })}
            className={selectClass}
          >
            <option value="">All leave types</option>
            {options?.leaveTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* TABLE */}
      {error ? (
        <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      ) : loading && !rows ? (
        <div className="space-y-2 p-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800"
            />
          ))}
        </div>
      ) : !rows?.length ? (
        <div className="px-4 py-16 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40">
            <Icon icon="tabler:calendar-plus" className="text-3xl text-emerald-700" />
          </span>
          <p className="mt-3 text-base font-semibold text-slate-800 dark:text-slate-200">
            {hasFilters
              ? "No leave matches these filters"
              : "No leave booked yet"}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {hasFilters
              ? "Try clearing the filters."
              : "When someone requests leave it will show up here."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Leave type</th>
                <th className="px-4 py-2.5">Dates</th>
                <th className="px-4 py-2.5 text-right">Days</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isMine =
                  Boolean(myEmployeeId) && row.employee_id === myEmployeeId;
                const mayDecide = canApprove && (isAdmin || !isMine);
                const status = STATUS_STYLES[row.status];

                return (
                  <tr
                    key={row.id}
                    className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50/70 dark:border-slate-800 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                          {initials(row.employee_name)}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {row.employee_name}
                            {isMine && (
                              <span className="ml-1.5 text-xs font-normal text-slate-500">
                                (you)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            {row.leave_no}
                            {row.department_name
                              ? ` · ${row.department_name}`
                              : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${COLOR_STYLES[row.leave_type_color].chip}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${COLOR_STYLES[row.leave_type_color].dot}`}
                        />
                        {row.leave_type_name}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800 dark:text-slate-200">
                        {formatLeaveRange(row.start_date, row.end_date)}
                      </div>
                      {leaveDetail(row, settings) && (
                        <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                          <Icon icon={row.duration_type === "full" ? "tabler:calendar-plus" : "tabler:clock"} />
                          {leaveDetail(row, settings)}
                        </div>
                      )}
                      {row.reason && (
                        <Hint label={row.reason}>
                          <div className="max-w-[260px] truncate text-xs text-slate-500">
                            {row.reason}
                          </div>
                        </Hint>
                      )}
                      {row.attachment_count > 0 && (
                        <button
                          type="button"
                          onClick={() => setProofFor(row)}
                          className="mt-1 inline-flex items-center gap-1 rounded text-xs font-medium text-emerald-800 hover:underline dark:text-emerald-300"
                        >
                          <Icon icon="tabler:paperclip" />
                          {row.attachment_count} {row.attachment_count === 1 ? "file" : "files"} attached
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatLeaveDays(row.total_days)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${status.className}`}
                      >
                        <Icon icon={status.icon} className="text-sm" />
                        {status.label}
                      </span>
                      {row.decided_by_name && row.status !== "pending" && (
                        <Hint label={row.decision_note}>
                          <div className="mt-1 w-fit text-[11px] text-slate-500">
                            by {row.decided_by_name}
                            {row.decided_at
                              ? `, ${format(parseISO(row.decided_at), "d MMM")}`
                              : ""}
                            {row.decision_note && (
                              <Icon
                                icon="tabler:message"
                                className="ml-1 inline text-xs"
                              />
                            )}
                          </div>
                        </Hint>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {row.status === "pending" && mayDecide && (
                          <>
                            <button
                              type="button"
                              onClick={() => onDecide(row, "approve")}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-800 px-2.5 text-xs font-semibold text-white hover:bg-emerald-900"
                            >
                              <Icon icon="tabler:check" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => onDecide(row, "reject")}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                            >
                              <Icon icon="tabler:x" />
                              Reject
                            </button>
                          </>
                        )}
                        {row.status === "approved" && mayDecide && (
                          <IconButton
                            icon="tabler:ban"
                            label="Cancel this leave"
                            onClick={() => onDecide(row, "cancel")}
                          />
                        )}
                        {row.status === "pending" && canEdit && (
                          <IconButton
                            icon="tabler:pencil"
                            label="Change request"
                            onClick={() => onEdit(row)}
                          />
                        )}
                        {row.status === "pending" && canEdit && (
                          <IconButton
                            icon="tabler:arrow-back-up"
                            label="Withdraw request"
                            tone="rose"
                            onClick={() => onWithdraw(row)}
                          />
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

      {proofFor && (
        <Dialog open onOpenChange={(next) => !next && setProofFor(null)}>
          <DialogContent className="max-w-md">
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
              <Icon icon="tabler:paperclip" className="text-2xl text-emerald-700" />
              Proof for {proofFor.leave_no}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {proofFor.employee_name} · {proofFor.leave_type_name} · {formatLeaveRange(proofFor.start_date, proofFor.end_date)}
            </DialogDescription>
            <AttachmentLinks module="leave" recordId={proofFor.id} title="Files" />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
