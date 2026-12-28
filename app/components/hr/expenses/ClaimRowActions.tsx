// app/components/hr/expenses/ClaimRowActions.tsx
// What HR can do with a claim from the table, depending on where it has got to.

import { TableAction } from "@/app/components/expenses/ClaimTable";
import type { ExpenseClaim } from "@/types/hr/expense";

const button = "inline-flex h-7 items-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold";

export default function ClaimRowActions({
  claim,
  mayDecide,
  can,
  onEdit,
  onApprove,
  onReject,
  onPay,
}: {
  claim: ExpenseClaim;
  mayDecide: boolean;
  can: { approve: boolean; pay: boolean; edit: boolean };
  onEdit: () => void;
  onApprove: () => void;
  onReject: () => void;
  onPay: () => void;
}) {
  if (claim.status === "pending" && can.approve && mayDecide) {
    return (
      <>
        <button type="button" onClick={onApprove} className={`${button} bg-emerald-800 text-white hover:bg-emerald-900`}>
          Approve
        </button>
        <button
          type="button"
          onClick={onReject}
          className={`${button} border border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40`}
        >
          Reject
        </button>
      </>
    );
  }
  if (claim.status === "approved" && can.pay && mayDecide) {
    return (
      <button
        type="button"
        onClick={onPay}
        className={`${button} border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300`}
      >
        Mark paid
      </button>
    );
  }
  if ((claim.status === "draft" || claim.status === "rejected") && can.edit) {
    return <TableAction label={`Change ${claim.claim_no}`} icon="tabler:edit" onClick={onEdit} />;
  }
  return null;
}
