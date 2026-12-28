// app/components/expenses/ClaimBadges.tsx

import { COLOR_STYLES } from "@/app/components/hr/leaves/leaveUi";
import type { ClaimStatus } from "@/types/hr/expense";
import type { LeaveColor } from "@/types/hr/leave";

import { CLAIM_STATUS_STYLES } from "./expenseUi";

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  const style = CLAIM_STATUS_STYLES[status];
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${style.className}`}>
      {style.label}
    </span>
  );
}

export function CategoryChip({ name, color, more = 0 }: { name: string | null; color: LeaveColor | null; more?: number }) {
  if (!name || !color) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${COLOR_STYLES[color].chip}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${COLOR_STYLES[color].dot}`} />
        {name}
      </span>
      {more > 0 && <span className="text-xs font-medium text-slate-500">+{more}</span>}
    </span>
  );
}
