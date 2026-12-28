// app/components/expenses/PolicyLimitsCard.tsx
// Each category's limit, and how close spending gets to it on average.

import { PortalCard } from "@/app/components/portal/PortalCard";
import { formatMoney, formatRate, limitText } from "@/lib/hr/expense-policy";
import type { ExpenseSettings, ExpenseSummary } from "@/types/hr/expense";

import { CHART_COLORS } from "./expenseUi";

const PERIOD: Record<string, string> = { day: "day", night: "night", month: "month" };

export default function PolicyLimitsCard({
  summary,
  settings,
  mine = false,
}: {
  summary: ExpenseSummary | undefined;
  settings: ExpenseSettings | undefined;
  mine?: boolean;
}) {
  const currency = summary?.currency ?? "GBP";

  return (
    <PortalCard icon="tabler:shield" title="Policy limits">
      {!summary || !settings ? (
        <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ) : (
        <div className="space-y-3.5">
          {summary.limits.map((l) => {
            const share = l.limit_amount && l.average !== null ? (l.average / l.limit_amount) * 100 : 0;
            return (
              <div key={l.category_id}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="text-slate-700 dark:text-slate-300">{l.name}</span>
                  <span className="whitespace-nowrap text-slate-500">
                    {l.kind === "mileage" ? `${formatRate(l.mileage_rate ?? 0, currency)} a mile` : limitText(l, currency)}
                  </span>
                </div>
                {l.kind === "mileage" ? (
                  <p className="mt-0.5 text-xs text-slate-500">{l.miles > 0 ? `${l.miles} miles this year` : "No miles claimed yet"}</p>
                ) : (
                  <>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(share, 100)}%`, background: share > 100 ? "#dc2626" : CHART_COLORS[l.color] }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {l.average === null
                        ? "Nothing spent yet"
                        : `Average ${formatMoney(l.average, currency)} a ${PERIOD[l.limit_period]}`}
                    </p>
                  </>
                )}
              </div>
            );
          })}
          <p className="text-xs text-slate-500">
            {mine ? "Your" : "Each person's"} average approved spending in {summary.year} against the limit.
            {settings.receipt_over > 0
              ? ` Lines over ${formatMoney(settings.receipt_over, currency)} need a receipt.`
              : " Every line needs a receipt."}
          </p>
          {settings.policy_notes && (
            <p className="whitespace-pre-line border-t border-slate-100 pt-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300">
              {settings.policy_notes}
            </p>
          )}
        </div>
      )}
    </PortalCard>
  );
}
