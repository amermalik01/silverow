// app/components/portal/useMyRecordActions.ts
// What everyone can do with their own records: clock in or out, and withdraw a waiting request.
// Used by the Employee Portal and My Profile.

"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

import { duration } from "@/app/components/hr/attendance/attendanceUi";
import { formatLeaveRange, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatClock } from "@/lib/hr/leave-days";
import type { AttendanceChangeRequest, AttendanceRecord } from "@/types/hr/attendance";
import type { LeaveRequest } from "@/types/hr/leave";

/** `onDone` runs after every change that was saved, to refresh the page. */
export function useMyRecordActions(onDone: () => void) {
  const confirm = useConfirm();
  const [clocking, setClocking] = useState(false);

  const clock = async (action: "in" | "out") => {
    setClocking(true);
    try {
      const record = await sendJson<AttendanceRecord>("/api/me/attendance/clock", "POST", { action });
      toast.success(
        action === "in"
          ? `Clocked in at ${formatClock(record.check_in ?? "00:00")}`
          : `Clocked out at ${formatClock(record.check_out ?? "00:00")} · worked ${duration(record.worked_minutes)}`,
      );
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record your time");
    } finally {
      setClocking(false);
    }
  };

  const withdraw = async (number: string, about: string, url: string) => {
    const ok = await confirm({
      title: `Withdraw ${number}?`,
      description: `${about}. It stays in your list as cancelled.`,
      confirmLabel: "Withdraw",
      tone: "danger",
    });
    if (!ok) return;

    try {
      await sendJson(url, "POST");
      toast.success(`${number} withdrawn`);
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not withdraw the request");
    }
  };

  const withdrawLeave = (row: LeaveRequest) =>
    withdraw(
      row.leave_no,
      `${row.leave_type_name}, ${formatLeaveRange(row.start_date, row.end_date)}`,
      `/api/me/leaves/${row.id}/withdraw`,
    );

  const withdrawChange = (q: AttendanceChangeRequest) =>
    withdraw(
      q.request_no,
      `Your request to change ${format(parseISO(q.attendance_date), "EEE d MMM")}`,
      `/api/me/attendance/requests/${q.id}/withdraw`,
    );

  return { clock, clocking, withdrawLeave, withdrawChange };
}
