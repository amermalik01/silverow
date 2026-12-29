// app/components/finance/bank-feed/ImportRecord.tsx
// One statement import: its figures and its bank lines. Can be deleted while none of its lines
// are matched, waiting for approval or reconciled.

"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { StatementImport } from "@/types/finance/bank-feed";
import type { FilterValue } from "@/types/table";

import { LineTable } from "./BankFeedTables";
import { BANK_FEED_API, ErrorNote, RecordHeader, WarningList, cardClass, errorText, fetchData, money, outlineButton, sendJson, shortDate } from "./bankFeedUi";

export default function ImportRecord({ id }: { id: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const { data, error } = useSWR<StatementImport, Error>(`${BANK_FEED_API}/imports/${id}`, fetchData<StatementImport>);
  const [filters, setFilters] = useState<FilterValue>({});

  const remove = async () => {
    if (!data) return;
    const ok = await confirm({
      title: `Delete ${data.import_no}?`,
      description: `Its ${data.line_count} bank lines are deleted too. Nothing posted is touched.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await sendJson(`${BANK_FEED_API}/imports/${id}`, "DELETE");
      toast.success(`${data.import_no} deleted`);
      router.push(`/${slug}/finance/bank-feed/imports`);
    } catch (err) {
      toast.error(errorText(err, "Could not delete the import"));
    }
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "Finance" },
          { label: "Bank Feed", href: `/${slug}/finance/bank-feed` },
          { label: "Statement Imports", href: `/${slug}/finance/bank-feed/imports` },
          { label: data?.import_no ?? "Import" },
        ]}
      />
      <ErrorNote message={error?.message} />
      {data && (
        <>
          <RecordHeader
            icon={/\.xls/i.test(data.file_name) ? "tabler:file-spreadsheet" : "tabler:file-type-csv"}
            title={`${data.import_no} · ${data.account_name}`}
            subtitle={
              <>
                <span>{data.file_name}</span>·<span>imported {shortDate(data.created_at.slice(0, 10))}</span>
                {data.created_by_name && <>· <span>by {data.created_by_name}</span></>}
              </>
            }
            actions={
              <>
                {can("bank_feed.delete") && (
                  <button type="button" onClick={() => void remove()} className={outlineButton}>
                    <Icon icon="tabler:trash" className="text-rose-600" />
                    Delete
                  </button>
                )}
                <button type="button" onClick={() => router.push(`/${slug}/finance/bank-feed/imports`)} className={outlineButton}>
                  Close
                </button>
              </>
            }
            tiles={[
              { icon: "tabler:calendar", label: "Period", value: `${shortDate(data.statement_from)} – ${shortDate(data.statement_to)}` },
              {
                icon: "tabler:list-details",
                label: "Transactions",
                value: `${data.line_count} imported`,
                sub: `${data.duplicate_count} already imported · ${data.skipped_count} rows left out`,
              },
              { icon: "tabler:arrows-exchange", label: "Money in / out", value: `${money(data.total_in, data.currency)} / ${money(data.total_out, data.currency)}` },
              {
                icon: "tabler:scale",
                label: "Statement balance",
                value: money(data.closing_balance, data.currency),
                sub: data.opening_balance !== null ? `opening ${money(data.opening_balance, data.currency)}` : undefined,
              },
            ]}
          />
          <WarningList warnings={data.warnings} />
          {data.notes && <p className={`${cardClass} px-4 py-3 text-sm text-slate-700`}>{data.notes}</p>}
          <section className={`${cardClass} min-w-0`}>
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              Bank lines · {data.matched_count} of {data.line_count} matched
            </div>
            <LineTable slug={slug} importId={id} filters={filters} onFiltersChange={setFilters} />
          </section>
        </>
      )}
    </div>
  );
}
