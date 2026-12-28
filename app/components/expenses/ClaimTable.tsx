// app/components/expenses/ClaimTable.tsx
// Expense claims in the shared DataTable. Used by HR's Claims and Payouts and by My Expenses.

"use client";

import { useCallback, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import { createColumnsConfigApi } from "@/app/components/DataTable/columnsConfigApi";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { fetchData, initials, personStyle } from "@/app/components/hr/leaves/leaveUi";
import { formatMoney } from "@/lib/hr/expense-policy";
import { CLAIM_STATUSES, PAY_BY, type ExpenseCategory, type ExpenseClaim, type ExpenseClaimPage } from "@/types/hr/expense";
import type { FetchParams, FetchResponse, FilterValue } from "@/types/table";

import { CategoryChip, ClaimStatusBadge } from "./ClaimBadges";
import { CLAIM_STATUS_STYLES, PAY_BY_LABEL, claimDates } from "./expenseUi";

export const byStatus = (status: string): FilterValue => ({ status: { type: "select", value: status } });

type Props = {
  moduleKey: "hr_expense_claims" | "hr_expense_payouts" | "my_expenses";
  /** The list to read, with its year: "/api/hr/expenses?year=2026". */
  url: string;
  categories: ExpenseCategory[] | undefined;
  filters?: FilterValue;
  onFiltersChange?: Dispatch<SetStateAction<FilterValue>>;
  /** Changes when the claims have to be read again. */
  refreshKey: number;
  onOpen: (claim: ExpenseClaim) => void;
  /** Buttons next to "View". */
  actions?: (claim: ExpenseClaim) => ReactNode;
  /** Told what is being shown (search and column filters), e.g. to export the same. */
  onQuery?: (query: string) => void;
};

function PersonCell({ claim }: { claim: ExpenseClaim }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${personStyle(claim.employee_id).soft}`}
      >
        {initials(claim.employee_name)}
      </span>
      <span className="truncate font-medium text-slate-900 dark:text-slate-100">{claim.employee_name}</span>
    </span>
  );
}

export function TableAction({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-slate-800 dark:hover:text-emerald-300"
    >
      <Icon icon={icon} className="text-base" />
    </button>
  );
}

export default function ClaimTable({
  moduleKey,
  url,
  categories,
  filters,
  onFiltersChange,
  refreshKey,
  onOpen,
  actions,
  onQuery,
}: Props) {
  const [error, setError] = useState("");

  const fetchClaims = useCallback(
    async (params: FetchParams): Promise<FetchResponse<ExpenseClaim>> => {
      const query = new URLSearchParams({ search: params.search ?? "" });
      if (params.sortBy) {
        query.set("sort", params.sortBy);
        query.set("dir", params.sortOrder?.toLowerCase() === "desc" ? "desc" : "asc");
      }
      const columns = Object.fromEntries(Object.entries(params.filters ?? {}).filter(([key]) => key !== "actions"));
      query.set("columns", JSON.stringify(columns));
      onQuery?.(query.toString());

      try {
        const page = await fetchData<ExpenseClaimPage>(
          `${url}&${query}&page=${params.page ?? 1}&pageSize=${params.pageSize ?? 20}&v=${refreshKey}`,
        );
        setError("");
        return { data: page.rows, totalRecords: page.total };
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the claims");
        throw err;
      }
    },
    [url, refreshKey, onQuery],
  );

  const columnsConfigApi = useMemo(
    () =>
      createColumnsConfigApi({
        status: CLAIM_STATUSES.map((s) => ({ value: s, label: CLAIM_STATUS_STYLES[s].label })),
        category_name: (categories ?? []).map((c) => ({ value: c.id, label: c.name })),
        over_limit: [
          { value: "over", label: "Over limit" },
          { value: "within", label: "Within limit" },
        ],
        pay_by: PAY_BY.map((p) => ({ value: p, label: PAY_BY_LABEL[p] })),
      }),
    [categories],
  );

  const renderCell = (claim: ExpenseClaim, columnKey: string): ReactNode => {
    switch (columnKey) {
      case "claim_no":
        return (
          <button
            type="button"
            onClick={() => onOpen(claim)}
            className="font-mono text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400"
          >
            {claim.claim_no}
          </button>
        );
      case "employee_name":
        return <PersonCell claim={claim} />;
      case "title":
        return (
          <span className="block min-w-0">
            <span className="block truncate font-medium text-slate-900 dark:text-slate-100" title={claim.title}>
              {claim.title}
            </span>
            {claim.status === "rejected" && claim.decision_note && (
              <span className="block truncate italic text-slate-500" title={claim.decision_note}>
                “{claim.decision_note}”
              </span>
            )}
          </span>
        );
      case "category_name":
        return <CategoryChip name={claim.category_name} color={claim.category_color} more={claim.category_count - 1} />;
      case "period_end":
        return <span className="whitespace-nowrap tabular-nums">{claimDates(claim.period_start, claim.period_end)}</span>;
      case "paid_on":
        return claim.paid_on ? format(parseISO(claim.paid_on), "dd MMM yyyy") : "—";
      case "total":
        return (
          <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(claim.total, claim.currency)}
          </span>
        );
      case "over_limit":
        return claim.over_limit ? (
          <span className="whitespace-nowrap font-semibold text-orange-700 dark:text-orange-400">Over limit</span>
        ) : (
          <span className="text-slate-500">Within</span>
        );
      case "status":
        return <ClaimStatusBadge status={claim.status} />;
      case "pay_by":
        return PAY_BY_LABEL[claim.pay_by];
      case "department_name":
        return claim.department_name ?? "—";
      case "payment_reference":
        return claim.payment_reference ?? "—";
      case "paid_by_name":
        return claim.paid_by_name ?? "—";
      case "actions":
        return (
          <span className="flex items-center gap-1">
            <TableAction label={`View ${claim.claim_no}`} icon="tabler:eye" onClick={() => onOpen(claim)} />
            {actions?.(claim)}
          </span>
        );
      default:
        return "—";
    }
  };

  return (
    <div>
      {error && (
        <div className="m-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}
      <DataTable<ExpenseClaim>
        moduleKey={moduleKey}
        fetchApi={fetchClaims}
        columnsConfigApi={columnsConfigApi}
        renderRowCell={renderCell}
        showStatusToggle={false}
        filters={filters}
        onFiltersChange={onFiltersChange}
        rowKey="id"
      />
    </div>
  );
}
