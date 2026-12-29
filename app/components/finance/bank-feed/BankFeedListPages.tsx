// app/components/finance/bank-feed/BankFeedListPages.tsx
// Bank Feed listing pages: Transactions, Statement Imports, Reconciliations and Accounts.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { FilterValue } from "@/types/table";

import { AccountTable, ImportTable, LineTable, ReconciliationTable } from "./BankFeedTables";
import NewReconciliationDialog from "./NewReconciliationDialog";
import { AccountFilter, ErrorNote, ModuleHeading, TableTabs, cardClass, primaryButtonClass, secondaryButtonClass, useFeedAccounts } from "./bankFeedUi";

const crumbs = (slug: string, label: string) => [
  { label: "Finance" },
  { label: "Bank Feed", href: `/${slug}/finance/bank-feed` },
  { label },
];

function useAccountParam() {
  const params = useSearchParams();
  const [accountId, setAccountId] = useState(params.get("account") ?? "");
  return [accountId, setAccountId] as const;
}

/* ------------------------------------------------------------------ transactions */

const LINE_TABS = [
  { key: "unmatched", label: "To match" },
  { key: "proposed", label: "Waiting for approval" },
  { key: "matched", label: "Matched" },
  { key: "reconciled", label: "Reconciled" },
  { key: "ignored", label: "Ignored" },
  { key: "all", label: "All" },
] as const;
type LineTab = (typeof LINE_TABS)[number]["key"];

export function TransactionsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const { accounts, error } = useFeedAccounts();
  const [accountId, setAccountId] = useAccountParam();
  const [tab, setTab] = useState<LineTab>("unmatched");
  const [filters, setFilters] = useState<FilterValue>({});
  const [total, setTotal] = useState<number | undefined>();

  return (
    <div className="space-y-4">
      <Breadcrumbs items={crumbs(slug, "Transactions")} />
      <ModuleHeading
        icon="tabler:arrows-exchange"
        title="Transactions"
        subtitle="Bank and card lines from the imported statements: match them to the ledger, or propose a receipt, payment or journal."
        actions={
          <>
            <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} />
            {can("bank_feed.create") && (
              <Link href={`/${slug}/finance/bank-feed/imports/new${accountId ? `?account=${accountId}` : ""}`} className={primaryButtonClass}>
                <Icon icon="tabler:upload" className="text-base" />
                Import statement
              </Link>
            )}
          </>
        }
      />
      <ErrorNote message={error?.message} />
      <section className={`${cardClass} min-w-0`}>
        <TableTabs
          tabs={LINE_TABS.map((t) => ({ ...t, count: t.key === tab ? total : undefined }))}
          active={tab}
          onChange={(t) => (setTab(t), setFilters({}), setTotal(undefined))}
        />
        <LineTable
          key={`${tab}-${accountId}`}
          slug={slug}
          accountId={accountId || undefined}
          status={tab === "all" ? undefined : tab}
          filters={filters}
          onFiltersChange={setFilters}
          onTotal={setTotal}
        />
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ imports */

export function ImportsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const { accounts } = useFeedAccounts();
  const [accountId, setAccountId] = useAccountParam();
  const [filters, setFilters] = useState<FilterValue>({});
  return (
    <div className="space-y-4">
      <Breadcrumbs items={crumbs(slug, "Statement Imports")} />
      <ModuleHeading
        icon="tabler:file-import"
        title="Statement Imports"
        subtitle="Every CSV and Excel statement imported, with what was added and skipped."
        actions={
          <>
            <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} />
            {can("bank_feed.create") && (
              <Link href={`/${slug}/finance/bank-feed/imports/new${accountId ? `?account=${accountId}` : ""}`} className={primaryButtonClass}>
                <Icon icon="tabler:upload" className="text-base" />
                Import statement
              </Link>
            )}
          </>
        }
      />
      <section className={`${cardClass} min-w-0`}>
        <ImportTable key={accountId} slug={slug} accountId={accountId || undefined} filters={filters} onFiltersChange={setFilters} />
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ reconciliations */

export function ReconciliationsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const { accounts } = useFeedAccounts();
  const [accountId, setAccountId] = useAccountParam();
  const [filters, setFilters] = useState<FilterValue>({});
  const [starting, setStarting] = useState(false);
  return (
    <div className="space-y-4">
      <Breadcrumbs items={crumbs(slug, "Reconciliations")} />
      <ModuleHeading
        icon="tabler:scale"
        title="Reconciliations"
        subtitle="Agree each account's ledger to its bank statement, then finalise to lock the cleared entries."
        actions={
          <>
            <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} />
            {can("bank_feed.create") && (
              <button type="button" onClick={() => setStarting(true)} className={primaryButtonClass}>
                <Icon icon="tabler:plus" className="text-base" />
                New reconciliation
              </button>
            )}
          </>
        }
      />
      <section className={`${cardClass} min-w-0`}>
        <ReconciliationTable key={accountId} slug={slug} accountId={accountId || undefined} filters={filters} onFiltersChange={setFilters} />
      </section>
      {starting && <NewReconciliationDialog accounts={accounts} accountId={accountId} onClose={() => setStarting(false)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ accounts */

export function AccountsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { can } = usePermissions();
  const [filters, setFilters] = useState<FilterValue>({});
  return (
    <div className="space-y-4">
      <Breadcrumbs items={crumbs(slug, "Accounts")} />
      <ModuleHeading
        icon="tabler:building-bank"
        title="Bank Feed Accounts"
        subtitle="Company bank and credit card accounts set up for Bank Feed. The accounts themselves are kept in Setup › Company › Bank Accounts."
        actions={
          <>
            <Link href={`/${slug}/setup/system/company?tab=bank-accounts`} className={secondaryButtonClass}>
              <Icon icon="tabler:building-bank" className="text-base" />
              Company bank accounts
            </Link>
            {can("bank_feed.create") && (
              <Link href={`/${slug}/finance/bank-feed/accounts/new`} className={primaryButtonClass}>
                <Icon icon="tabler:plus" className="text-base" />
                Set up an account
              </Link>
            )}
          </>
        }
      />
      <section className={`${cardClass} min-w-0`}>
        <AccountTable slug={slug} filters={filters} onFiltersChange={setFilters} />
      </section>
    </div>
  );
}
