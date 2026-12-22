// app/components/parties/PartyList.tsx

"use client";

import { useMemo, useCallback, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";

import { DataTable } from "@/app/components/DataTable/DataTable";
import { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";
import { getPartyCellRenderers, PartyRecord } from "./partyCellRenderers";
import Breadcrumbs from "../layout/shared/breadcrumb/BreadcrumbComp";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PermissionCode } from "@/types/rbac";
import PartyExportButton from "./PartyExportButton";
import PartyDashboard, {
  PeriodSelect,
  type PeriodKey,
} from "./dashboard/PartyDashboard";

type RoleFlag = "is_crm_lead" | "is_srm_vendor" | "is_customer" | "is_supplier";

type Props = {
  slug?: string;
  title: string;
  moduleKey?: string;
  roleFlag: RoleFlag;
  basePath: string;
};

/** Setup › Roles permission module of each area. */
const PERMISSION_MODULE: Record<RoleFlag, string> = {
  is_customer: "customer",
  is_supplier: "supplier",
  is_crm_lead: "crm_lead",
  is_srm_vendor: "srm",
};

/** Singular label for the "New …" button. */
const NEW_LABEL: Record<RoleFlag, string> = {
  is_customer: "New Customer",
  is_supplier: "New Supplier",
  is_crm_lead: "New Lead",
  is_srm_vendor: "New SRM",
};

export default function PartyList({
  slug = "parties",
  title,
  moduleKey = "parties",
  roleFlag,
  basePath,
}: Props) {
  const router = useRouter();
  const { can } = usePermissions();
  const canCreate = can(`${PERMISSION_MODULE[roleFlag]}.create` as PermissionCode);
  const canExport = can(`${PERMISSION_MODULE[roleFlag]}.export` as PermissionCode);
  /* Last search / filters / sort the table asked for, so Export matches what is on screen */
  const lastParams = useRef<FetchParams | null>(null);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  /* ?view=list shows the full-page listing; otherwise the dashboard */
  const view = searchParams.get("view") === "list" ? "list" : "dashboard";
  const [period, setPeriod] = useState<PeriodKey>("this_month");

  const changeView = useCallback(
    (next: "list" | "dashboard") => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === "list") params.set("view", "list");
      else params.delete("view");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  // 1. Memoize renderers dictionary based on navigation/role props
  const cellRenderers = useMemo(() => {
    return getPartyCellRenderers(slug, roleFlag, basePath);
  }, [slug, roleFlag, basePath]);

  // 2. Memoize cell renderer execution callback
  const renderRowCell = useCallback(
    (row: PartyRecord, columnKey: string) => {
      const renderer = cellRenderers[columnKey as keyof typeof cellRenderers];
      return renderer ? renderer(row) : undefined;
    },
    [cellRenderers],
  );

  // 3. Stable reference for pagination/search fetch handler
  const fetchParties = useCallback(
    async (params: FetchParams): Promise<FetchResponse<PartyRecord>> => {
      lastParams.current = params;
      const res = await fetch("/api/parties/listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...params, role: roleFlag }),
      });
      return res.json();
    },
    [roleFlag],
  );

  // 4. Memoize table configuration API object reference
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

  const isList = view === "list";

  const outlineButton =
    "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900";

  /* border border-slate-200  px-3.5 text-slate-800 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800*/
  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={
          isList
            ? [{ label: title, href: pathname }, { label: "List" }]
            : [{ label: title }, { label: "Dashboard" }]
        }
      />
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
            {isList ? `${title} List` : `${title} Dashboard`}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isList ? (
            <>
              <button
                type="button"
                onClick={() => changeView("dashboard")}
                className={outlineButton}
                title="Back to the dashboard"
              >
                <Icon
                  icon="tabler:layout-dashboard"
                  className="h-4.5 w-4.5 text-white"
                />
                Dashboard
              </button>
              {canExport && (
                <PartyExportButton
                  role={roleFlag}
                  title={title}
                  moduleKey={moduleKey}
                  getParams={() => lastParams.current}
                  getColumns={() => columnsConfigApi.get(moduleKey)}
                />
              )}
              {/* <button
                type="button"
                onClick={() => changeView("dashboard")}
                className={outlineButton}
                title="Close the list"
              > text-emerald-700
                <Icon icon="tabler:x" className="h-4.5 w-4.5" />
                Cancel
              </button> */}
            </>
          ) : (
            <>
              <PeriodSelect value={period} onChange={setPeriod} />
              <button
                type="button"
                onClick={() => changeView("list")}
                className={outlineButton}
                title={`Show all ${title.toLowerCase()}`}
              >
                <Icon
                  icon="tabler:list-details"
                  className="h-4.5 w-4.5 text-white"
                />
                {title} List
              </button>
            </>
          )}

          {canCreate && (
          <Link
            href={`/${slug}/${basePath}/new`}
            className="flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:plus" className="text-base" />
            {NEW_LABEL[roleFlag]}
          </Link>
          )}
        </div>
      </div>

      {isList ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
          <DataTable<PartyRecord>
            moduleKey={moduleKey}
            fetchApi={fetchParties}
            columnsConfigApi={columnsConfigApi}
            renderRowCell={renderRowCell}
            enableRowSelection={true}
            rowKey="id"
          />
        </div>
      ) : (
        <PartyDashboard
          slug={slug}
          basePath={basePath}
          roleFlag={roleFlag}
          period={period}
          onViewAll={() => changeView("list")}
        />
      )}
    </div>
  );
}
