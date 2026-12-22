// app/components/finance/journals/JournalList.tsx

"use client";

import { useMemo, useCallback, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";
import { getJournalCellRenderers, JournalRecord } from "./journalCellRenderers";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { JOURNAL_SOURCE_AREA, useFinanceAccess } from "../hooks/useFinanceAccess";

type StatusFilter = "unposted" | "posted" | "all";

const STATUS_TABS: { key: StatusFilter; label: string; icon: string; hint: string }[] = [
  { key: "unposted", label: "Open", icon: "tabler:file-pencil", hint: "Draft journals waiting to be posted" },
  { key: "posted", label: "Posted", icon: "tabler:circle-check", hint: "Journals posted to the ledger" },
  { key: "all", label: "All Journals", icon: "tabler:list-details", hint: "Every journal for this module" },
];

type Props = {
  slug?: string;
  title: string;
  moduleKey: string;
  sourceType: "CUSTOMER_JOURNAL" | "SUPPLIER_JOURNAL" | "GENERAL";
  createPath: string;
};

export default function JournalList({
  slug = "",
  title,
  moduleKey,
  sourceType,
  createPath,
}: Props) {
  const [status, setStatus] = useState<StatusFilter>("unposted");
  const access = useFinanceAccess(JOURNAL_SOURCE_AREA[sourceType]);

  // Custom cell renderers (entry links, formatted numbers, status badges)
  const cellRenderers = useMemo(() => {
    return getJournalCellRenderers(slug, createPath);
  }, [slug, createPath]);

  const renderRowCell = useCallback(
    (row: JournalRecord, columnKey: string) => {
      const renderer = cellRenderers[columnKey as keyof typeof cellRenderers];
      return renderer ? renderer(row) : undefined;
    },
    [cellRenderers],
  );

  // Fetch API callback bound to current status tab & source type
  const fetchJournals = useCallback(
    async (params: FetchParams): Promise<FetchResponse<JournalRecord>> => {
      const res = await fetch("/api/finance/journals/listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...params,
          source: sourceType,
          status: status === "all" ? undefined : status,
        }),
      });
      return res.json();
    },
    [sourceType, status],
  );

  const columnsConfigApi = useMemo(
    () => ({
      get: async (key: string): Promise<ColumnConfig[]> => {
        const res = await fetch(`/api/table-config?moduleKey=${key}`);
        return res.json();
      },
      save: async (key: string, configs: ColumnConfig[]): Promise<void> => {
        await fetch("/api/table-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ moduleKey: key, configs }),
        });
      },
      reset: async (key: string): Promise<ColumnConfig[]> => {
        await fetch(`/api/table-config/reset?moduleKey=${key}`, {
          method: "POST",
        });
        const res = await fetch(`/api/table-config?moduleKey=${key}`);
        return res.json();
      },
    }),
    [],
  );

  const listPath = createPath.replace("/create", "");
  const activeTab = STATUS_TABS.find((t) => t.key === status) ?? STATUS_TABS[0];

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: `${title}`, href: listPath }]} />
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm sm:flex">
            <Icon icon="tabler:notebook" className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
              {title}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {access.canCreate && (
          <Link
            href={createPath}
            className="flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:plus" className="text-base" />
            New Journal
          </Link>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        {/* Accounting lifecycle status tabs */}
        <div className="flex flex-col gap-2 border-b border-slate-200/90 px-4 pt-2 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex gap-1">
            {STATUS_TABS.map((tab) => {
              const active = status === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatus(tab.key)}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
                    active
                      ? "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon
                    icon={tab.icon}
                    className={`h-4.5 w-4.5 ${active ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`}
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <p className="hidden pb-3 text-xs text-slate-500 dark:text-slate-400 sm:block">
            {activeTab.hint}
          </p>
        </div>

        {/* Data table */}
        <DataTable<JournalRecord>
          key={status} // Resets grid parameters cleanly on tab switches
          moduleKey={moduleKey}
          fetchApi={fetchJournals}
          columnsConfigApi={columnsConfigApi}
          renderRowCell={renderRowCell}
        />
      </div>
    </div>
  );
}
