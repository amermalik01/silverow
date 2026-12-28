// app/components/portal/leave/LeaveProofDialog.tsx
// The files attached to one of my leave requests. Used by My Leave and My Profile.

"use client";

import { Icon } from "@iconify/react";

import { formatLeaveRange } from "@/app/components/hr/leaves/leaveUi";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { LeaveRequest } from "@/types/hr/leave";

export default function LeaveProofDialog({ request, onClose }: { request: LeaveRequest; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:paperclip" className="text-2xl text-emerald-700" />
          Proof for {request.leave_no}
        </DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          {request.leave_type_name} · {formatLeaveRange(request.start_date, request.end_date)}
        </DialogDescription>
        <AttachmentLinks module="leave" recordId={request.id} title="Files" />
      </DialogContent>
    </Dialog>
  );
}
