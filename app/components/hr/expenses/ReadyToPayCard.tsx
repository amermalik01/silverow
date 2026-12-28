// app/components/hr/expenses/ReadyToPayCard.tsx
// Every approved claim that hasn't been paid back yet, whatever year it is from.

import { format, parseISO } from "date-fns";

import { initials, primaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import { PortalCard } from "@/app/components/portal/PortalCard";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { ExpenseClaim } from "@/types/hr/expense";

export default function ReadyToPayCard({
  claims,
  currency,
  canPay,
  onOpen,
  onPayAll,
}: {
  claims: ExpenseClaim[] | undefined;
  currency: string;
  canPay: boolean;
  onOpen: (claim: ExpenseClaim) => void;
  onPayAll: () => void;
}) {
  const total = claims?.reduce((sum, c) => sum + c.total, 0) ?? 0;

  return (
    <PortalCard
      icon="tabler:credit-card"
      title="Ready to pay"
      actions={<span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">{formatMoney(total, currency)}</span>}
    >
      {!claims ? (
        <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : claims.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Everything approved has been paid back.</p>
      ) : (
        <>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {claims.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpen(c)}
                  className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                    {initials(c.employee_name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-slate-900 dark:text-slate-100">{c.employee_name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {[c.category_name, c.decided_at && `approved ${format(parseISO(c.decided_at), "d MMM")}`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{formatMoney(c.total, c.currency)}</span>
                </button>
              </li>
            ))}
          </ul>
          {canPay && (
            <button type="button" onClick={onPayAll} className={`${primaryButtonClass} mt-3 w-full`}>
              Mark all as paid
            </button>
          )}
        </>
      )}
    </PortalCard>
  );
}
