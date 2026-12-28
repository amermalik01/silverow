// app/components/hr/expenses/ExpenseManagement.tsx
// HR → Expenses: approve claims, record what was paid back, and see where the money goes.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import ClaimDialog from "@/app/components/expenses/ClaimDialog";
import ClaimTable, { TableAction, byStatus } from "@/app/components/expenses/ClaimTable";
import { SpendByCategoryCard, SpendingTrendCard } from "@/app/components/expenses/ExpenseCharts";
import PolicyLimitsCard from "@/app/components/expenses/PolicyLimitsCard";
import YearStepper from "@/app/components/expenses/YearStepper";
import { cardClass, fetchData, primaryButtonClass, secondaryButtonClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatMoney } from "@/lib/hr/expense-policy";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { ExpenseClaim, ExpenseClaimPage, ExpenseOptions, ExpenseSummary } from "@/types/hr/expense";
import type { FilterValue } from "@/types/table";

import ByEmployeeTab from "./ByEmployeeTab";
import ClaimRowActions from "./ClaimRowActions";
import ExpenseCategoriesDialog from "./ExpenseCategoriesDialog";
import ExpensePolicyDialog from "./ExpensePolicyDialog";
import PaymentDialog from "./PaymentDialog";
import ReadyToPayCard from "./ReadyToPayCard";
import RejectClaimDialog from "./RejectClaimDialog";

const API = "/api/hr/expenses";
const TO_PAY = `${API}?pageSize=500&columns=${encodeURIComponent(JSON.stringify(byStatus("approved")))}`;

const TABS = [
  { key: "claims", label: "Claims" },
  { key: "payouts", label: "Payouts" },
  { key: "employees", label: "By employee" },
] as const;

type Tab = (typeof TABS)[number]["key"];

const load = <T,>([url]: [string, number]) => fetchData<T>(url);

export default function ExpenseManagement() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const confirm = useConfirm();
  const { can, isAdmin } = usePermissions();

  const [year, setYear] = useState(() => new Date().getFullYear());
  const [tab, setTab] = useState<Tab>("claims");
  const [filters, setFilters] = useState<FilterValue>(() => (searchParams.get("status") === "pending" ? byStatus("pending") : {}));
  /** The search and filters the claims table shows now, for the export. */
  const [query, setQuery] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ExpenseClaim | null>(null);
  const [paying, setPaying] = useState<ExpenseClaim[] | null>(null);
  const [dialog, setDialog] = useState<"policy" | "categories" | null>(null);

  const { data: options, mutate: refreshOptions } = useSWR<ExpenseOptions, Error>(`${API}/options`, fetchData<ExpenseOptions>);
  const { data: summary, error: summaryError } = useSWR<ExpenseSummary, Error>([`${API}/summary?year=${year}`, refreshKey], load<ExpenseSummary>, {
    keepPreviousData: true,
  });
  const { data: toPay } = useSWR<ExpenseClaimPage, Error>([TO_PAY, refreshKey], load<ExpenseClaimPage>, {
    keepPreviousData: true,
  });

  const currency = options?.currency ?? "GBP";
  const money = (amount: number) => formatMoney(amount, currency);
  const refresh = () => setRefreshKey((k) => k + 1);
  const mayPay = can("employee_expenses.post");
  // Nobody but an admin can record the payment of their own claim.
  const payable = toPay?.rows.filter((c) => isAdmin || c.employee_id !== options?.myEmployeeId);

  const show = (next: FilterValue) => {
    setTab("claims");
    setFilters(next);
    document.getElementById("expense-claims")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /** Runs a change, says what happened and offers to undo it. */
  const change = async (url: string, body: object, message: string, undo?: () => Promise<boolean>): Promise<boolean> => {
    try {
      await sendJson(url, "POST", body);
      toast.success(message, undo && { action: { label: "Undo", onClick: () => void undo() } });
      refresh();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the claim");
      refresh();
      return false;
    }
  };

  const reopen = (claim: ExpenseClaim) =>
    change(`${API}/${claim.id}/decision`, { action: "reopen" }, `${claim.claim_no} is waiting for approval again`);

  const approve = async (claim: ExpenseClaim) => {
    if (
      claim.over_limit &&
      !(await confirm({
        title: `Approve ${claim.claim_no} over the policy limit?`,
        description: `${claim.employee_name} is claiming ${formatMoney(claim.total, claim.currency)} and at least one line is over its limit.`,
        confirmLabel: "Approve anyway",
        cancelLabel: "Go back",
        tone: "warning",
      }))
    ) {
      return;
    }
    const done = await change(`${API}/${claim.id}/decision`, { action: "approve" }, `${claim.claim_no} approved`, () => reopen(claim));
    if (done) setOpenId(null);
  };

  const undoPayment = (list: ExpenseClaim[]) =>
    change(
      `${API}/payments`,
      { action: "undo", claim_ids: list.map((c) => c.id) },
      list.length === 1 ? `${list[0].claim_no} is waiting to be paid again` : `${list.length} claims are waiting to be paid again`,
    );

  const kpis = [
    {
      label: "Waiting for approval",
      icon: "tabler:hourglass",
      value: summary && String(summary.waiting.count),
      sub: summary && `${summary.waiting.count === 1 ? "claim" : "claims"} · ${money(summary.waiting.total)}`,
      onClick: () => show(byStatus("pending")),
      title: "Show claims to approve",
    },
    {
      label: "Approved, to be paid",
      icon: "tabler:credit-card",
      value: summary && String(summary.toPay.count),
      sub: summary && `${summary.toPay.count === 1 ? "claim" : "claims"} · ${money(summary.toPay.total)}`,
      onClick: () => show(byStatus("approved")),
      title: "Show claims to pay",
    },
    {
      label: `Reimbursed in ${summary?.reimbursed.month ?? year}`,
      icon: "tabler:history",
      value: summary && money(summary.reimbursed.total),
      onClick: () => setTab("payouts"),
      title: "Show payouts",
    },
    {
      label: `Spent in ${year}`,
      icon: "tabler:coin",
      value: summary && money(summary.spent),
      onClick: () => setTab("employees"),
      title: "Show spending by employee",
    },
  ];

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "HR", href: `/${slug}/hr` }, { label: "Expenses & Reimbursements" }]} />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:receipt" className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Expenses &amp; Reimbursements</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Submit expense claims, approve spending and pay back what employees spent.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <YearStepper year={year} onChange={setYear} />
          {can("employee_expenses.edit") && (
            <>
              <button type="button" disabled={!options} onClick={() => setDialog("policy")} className={secondaryButtonClass}>
                <Icon icon="tabler:shield" className="text-base" />
                Expense policy
              </button>
              <button type="button" disabled={!options} onClick={() => setDialog("categories")} className={secondaryButtonClass}>
                <Icon icon="tabler:adjustments-horizontal" className="text-base" />
                Categories
              </button>
            </>
          )}
          {can("employee_expenses.export") && (
            <a href={`${API}/export?year=${year}&${query}`} className={secondaryButtonClass}>
              <Icon icon="tabler:download" className="text-base" />
              Export
            </a>
          )}
          {can("employee_expenses.create") && (
            <Link href={`/${slug}/hr/expenses/new`} className={primaryButtonClass}>
              <Icon icon="tabler:plus" className="text-base" />
              New claim
            </Link>
          )}
        </div>
      </div>

      {summaryError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {summaryError.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, i) => (
          <KpiCard key={k.icon} tone={KPI_TONE_ORDER[i]} icon={k.icon} label={k.label} value={k.value ?? ""} sub={k.sub} onClick={k.onClick} title={k.title} loading={!k.value} />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <SpendingTrendCard summary={summary} year={year} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <SpendByCategoryCard summary={summary} year={year} pickEmployee onReviewOverLimit={() => show({ ...byStatus("pending"), over_limit: { type: "select", value: "over" } })} />
        </div>
      </div>

      <section id="expense-claims" className={`${cardClass} min-w-0 scroll-mt-24`}>
        <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 px-3 pt-2 dark:border-slate-800">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                tab === t.key
                  ? "border-emerald-700 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60"
              }`}
            >
              {t.label}
              {t.key === "claims" && (summary?.waiting.count ?? 0) > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                  {summary?.waiting.count}
                </span>
              )}
            </button>
          ))}
        </div>
        {tab === "claims" && (
          <ClaimTable
            key="claims"
            moduleKey="hr_expense_claims"
            url={`${API}?year=${year}`}
            categories={options?.categories}
            filters={filters}
            onFiltersChange={setFilters}
            refreshKey={refreshKey}
            onQuery={setQuery}
            onOpen={(c) => setOpenId(c.id)}
            actions={(c) => (
              <ClaimRowActions
                claim={c}
                // Nobody but an admin decides on or pays their own claim.
                mayDecide={isAdmin || c.employee_id !== options?.myEmployeeId}
                can={{ approve: can("employee_expenses.approve"), pay: mayPay, edit: can("employee_expenses.edit") }}
                onEdit={() => router.push(`/${slug}/hr/expenses/${c.id}/edit`)}
                onApprove={() => void approve(c)}
                onReject={() => setRejecting(c)}
                onPay={() => setPaying([c])}
              />
            )}
          />
        )}
        {tab === "payouts" && (
          <ClaimTable
            key="payouts"
            moduleKey="hr_expense_payouts"
            url={`${API}?paid_year=${year}`}
            categories={options?.categories}
            refreshKey={refreshKey}
            onOpen={(c) => setOpenId(c.id)}
            actions={(c) =>
              mayPay &&
              (isAdmin || c.employee_id !== options?.myEmployeeId) && (
                <TableAction label={`Undo the payment of ${c.claim_no}`} icon="tabler:arrow-back-up" onClick={() => void undoPayment([c])} />
              )
            }
          />
        )}
        {tab === "employees" && <ByEmployeeTab summary={summary} onPick={(name) => show({ employee_name: { type: "text", value: name } })} />}
      </section>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ReadyToPayCard claims={payable} currency={currency} canPay={mayPay} onOpen={(c) => setOpenId(c.id)} onPayAll={() => payable && setPaying(payable)} />
        <PolicyLimitsCard summary={summary} settings={options?.settings} />
      </div>

      {openId && (
        <ClaimDialog
          url={`${API}/${openId}`}
          onClose={() => setOpenId(null)}
          actions={(claim) =>
            claim.status === "pending" &&
            can("employee_expenses.approve") &&
            (isAdmin || claim.employee_id !== options?.myEmployeeId) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOpenId(null);
                    setRejecting(claim);
                  }}
                  className={secondaryButtonClass}
                >
                  Reject
                </button>
                <button type="button" onClick={() => void approve(claim)} className={primaryButtonClass}>
                  <Icon icon="tabler:check" className="text-base" />
                  Approve
                </button>
              </>
            )
          }
        />
      )}
      {rejecting && (
        <RejectClaimDialog
          claim={rejecting}
          onClose={() => setRejecting(null)}
          onReject={(note) =>
            change(`${API}/${rejecting.id}/decision`, { action: "reject", note }, `${rejecting.claim_no} rejected`, () => reopen(rejecting))
          }
        />
      )}
      {paying && (
        <PaymentDialog
          claims={paying}
          onClose={() => setPaying(null)}
          onPaid={(list) => {
            toast.success(list.length === 1 ? `${list[0].claim_no} marked as paid` : `${list.length} claims marked as paid`, {
              action: { label: "Undo", onClick: () => void undoPayment(list) },
            });
            refresh();
          }}
        />
      )}
      {dialog === "policy" && options && (
        <ExpensePolicyDialog settings={options.settings} currency={currency} onClose={() => setDialog(null)} onSaved={() => void refreshOptions()} />
      )}
      {dialog === "categories" && options && (
        <ExpenseCategoriesDialog
          categories={options.categories}
          currency={currency}
          onClose={() => setDialog(null)}
          onChanged={() => {
            refresh();
            return refreshOptions();
          }}
        />
      )}
    </div>
  );
}
