// app/components/portal/expenses/MyExpenses.tsx
// Employee Portal → My Expenses: claim back what I spent and follow it until it is paid.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import ClaimDialog from "@/app/components/expenses/ClaimDialog";
import ClaimTable, { TableAction, byStatus } from "@/app/components/expenses/ClaimTable";
import { SpendByCategoryCard } from "@/app/components/expenses/ExpenseCharts";
import PolicyLimitsCard from "@/app/components/expenses/PolicyLimitsCard";
import YearStepper from "@/app/components/expenses/YearStepper";
import { useClaimActions } from "@/app/components/expenses/useClaimActions";
import { cardClass, fetchData, primaryButtonClass } from "@/app/components/hr/leaves/leaveUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { formatMoney } from "@/lib/hr/expense-policy";
import type { ExpenseClaim, ExpenseOptions, ExpenseSummary } from "@/types/hr/expense";
import type { FilterValue } from "@/types/table";

import PortalPage from "../PortalPage";
import { useMyEmployee } from "../useMyEmployee";

const API = "/api/me/expenses";

const load = <T,>([url]: [string, number]) => fetchData<T>(url);

export default function MyExpenses() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { linked } = useMyEmployee();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [filters, setFilters] = useState<FilterValue>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const { takeBack, cancel, restore } = useClaimActions(API, () => setRefreshKey((k) => k + 1));

  const { data: options, error: optionsError } = useSWR<ExpenseOptions, Error>(linked ? `${API}/options` : null, fetchData<ExpenseOptions>);
  const { data: summary, error: summaryError } = useSWR<ExpenseSummary, Error>(
    linked ? [`${API}/summary?year=${year}`, refreshKey] : null,
    load<ExpenseSummary>,
    { keepPreviousData: true },
  );
  const error = optionsError ?? summaryError;
  const base = `/${slug}/portal/expenses`;

  const rowActions = (claim: ExpenseClaim) => (
    <>
      {(claim.status === "draft" || claim.status === "rejected") && (
        <>
          <TableAction label={`Change ${claim.claim_no}`} icon="tabler:edit" onClick={() => router.push(`${base}/${claim.id}/edit`)} />
          <TableAction label={`Cancel ${claim.claim_no}`} icon="tabler:ban" onClick={() => void cancel(claim)} />
        </>
      )}
      {claim.status === "pending" && (
        <TableAction label={`Take ${claim.claim_no} back to change it`} icon="tabler:arrow-back-up" onClick={() => void takeBack(claim)} />
      )}
      {claim.status === "cancelled" && (
        <TableAction label={`Restore ${claim.claim_no} as a draft`} icon="tabler:restore" onClick={() => void restore(claim)} />
      )}
    </>
  );

  const money = (amount: number) => formatMoney(amount, summary?.currency ?? "GBP");
  const claimsWord = (count: number) => (count === 1 ? "claim" : "claims");
  const kpis = [
    {
      label: "Waiting for approval",
      icon: "tabler:hourglass",
      value: summary && String(summary.waiting.count),
      sub: summary && `${claimsWord(summary.waiting.count)} · ${money(summary.waiting.total)}`,
      status: "pending" as const,
    },
    {
      label: "Approved, to be paid",
      icon: "tabler:credit-card",
      value: summary && String(summary.toPay.count),
      sub: summary && `${claimsWord(summary.toPay.count)} · ${money(summary.toPay.total)}`,
      status: "approved" as const,
    },
    {
      label: `Paid back in ${year}`,
      icon: "tabler:history",
      value: summary && money(summary.reimbursedYear),
      status: "reimbursed" as const,
    },
    {
      label: "Drafts to finish",
      icon: "tabler:pencil",
      value: summary && String(summary.drafts),
      sub: summary && claimsWord(summary.drafts),
      status: "draft" as const,
    },
  ];

  return (
    <PortalPage
      title="My Expenses"
      icon="tabler:receipt"
      description="Claim back what you spent for work and see when it is paid."
      actions={
        <>
          <YearStepper
            year={year}
            onChange={setYear}
          />
          <Link href={`${base}/new`} className={primaryButtonClass}>
            <Icon icon="tabler:plus" className="text-base" />
            New Claim
          </Link>
        </>
      }
    >
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {error.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, i) => (
          <KpiCard
            key={k.icon}
            tone={KPI_TONE_ORDER[i]}
            icon={k.icon}
            label={k.label}
            value={k.value ?? ""}
            sub={k.sub}
            loading={!k.value}
            onClick={() => setFilters(filters.status?.value === k.status ? {} : byStatus(k.status))}
            title="Show these claims"
          />
        ))}
      </div>

      {linked && (
        <section className={`${cardClass} min-w-0`}>
          <ClaimTable
            moduleKey="my_expenses"
            url={`${API}?year=${year}`}
            categories={options?.categories}
            filters={filters}
            onFiltersChange={setFilters}
            refreshKey={refreshKey}
            onOpen={(c) => setOpenId(c.id)}
            actions={rowActions}
          />
        </section>
      )}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <SpendByCategoryCard summary={summary} year={year} />
        <PolicyLimitsCard summary={summary} settings={options?.settings} mine />
      </div>

      {openId && <ClaimDialog url={`${API}/${openId}`} onClose={() => setOpenId(null)} />}
    </PortalPage>
  );
}
