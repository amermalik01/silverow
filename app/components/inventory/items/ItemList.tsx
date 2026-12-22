// app/components/inventory/items/ItemList.tsx

"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { usePermissions } from "@/lib/hooks/usePermissions";
import ListExportButton from "@/app/components/shared/ListExportButton";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";

import { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { getItemCellRenderers } from "./ItemCellRenderers";
import { ItemListing } from "@/lib/services/inventory/Items.service";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { PeriodSelect, type PeriodKey } from "@/app/components/parties/dashboard/PartyDashboard";
import ItemDashboard from "./dashboard/ItemDashboard";

type Props = {
  slug: string;
};

export default function ItemList({ slug }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  /* ?view=list shows the full-page listing; otherwise the dashboard */
  const view = searchParams.get("view") === "list" ? "list" : "dashboard";
  const [period, setPeriod] = useState<PeriodKey>("this_year");

  const changeView = useCallback(
    (next: "list" | "dashboard") => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === "list") params.set("view", "list");
      else params.delete("view");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  /* Role permissions (Setup › Roles › Items) */
  const { can } = usePermissions();
  const canCreate = can("product.create");
  const canEdit = can("product.edit");
  const canDelete = can("product.delete");
  const canExport = can("product.export");
  const lastParams = useRef<FetchParams | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const deleteItem = useCallback(async (row: ItemListing) => {
    const label = [row.item_code, row.name].filter(Boolean).join(" · ") || "this item";
    if (!window.confirm(`Delete ${label}? Items used in documents or stock movements can't be deleted.`)) return;
    try {
      const res = await fetch(`/api/inventory/items/${row.id}`, { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(body.error || body.message || "The item could not be deleted.");
      toast.success(`${label} deleted.`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The item could not be deleted.");
    }
  }, []);

  // 1. Cell renderers registry
  const cellRenderers = useMemo(
    () => getItemCellRenderers(slug, { canEdit, canDelete, onDelete: (row) => void deleteItem(row as unknown as ItemListing) }),
    [slug, canEdit, canDelete, deleteItem],
  );

  // 2. Cell dispatcher
  const renderRowCell = useCallback(
    (row: ItemListing, columnKey: string) => {
      const renderer = cellRenderers[columnKey as keyof typeof cellRenderers];
      return renderer ? renderer(row) : undefined;
    },
    [cellRenderers],
  );

  // 3. Data fetcher (stable so the table does not reload on every render)
  const fetchItems = useCallback(
    async (params: FetchParams): Promise<FetchResponse<ItemListing>> => {
      void reloadKey;
      lastParams.current = params;
      const res = await fetch("/api/inventory/items/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return res.json();
    },
    [reloadKey],
  );

  // 4. Configuration APIs
  const columnsConfigApi = useMemo(
    () => ({
      get: async (moduleKey: string): Promise<ColumnConfig[]> => {
        const res = await fetch(`/api/table-config?moduleKey=${moduleKey}`);
        return res.json();
      },
      save: async (moduleKey: string, configs: ColumnConfig[]): Promise<void> => {
        await fetch("/api/table-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ moduleKey, configs }),
        });
      },
      reset: async (moduleKey: string): Promise<ColumnConfig[]> => {
        await fetch(`/api/table-config/reset?moduleKey=${moduleKey}`, {
          method: "POST",
        });
        const res = await fetch(`/api/table-config?moduleKey=${moduleKey}`);
        return res.json();
      },
    }),
    [],
  );

  const isList = view === "list";

  const outlineButton =
    "flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={
          isList
            ? [{ label: "Items", href: pathname }, { label: "List" }]
            : [{ label: "Items" }]
        }
      />
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
            {isList ? "Items List" : "Items Dashboard"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isList ? (
            <>
              <button type="button" onClick={() => changeView("dashboard")} className={outlineButton} title="Back to the dashboard">
                <Icon icon="tabler:layout-dashboard" className="h-4.5 w-4.5 text-emerald-700" />
                Dashboard
              </button>
              {canExport && (
                <ListExportButton
                  endpoint="/api/inventory/items/export"
                  title="Items"
                  moduleKey="inventory_items"
                  getParams={() => lastParams.current}
                  getColumns={() => columnsConfigApi.get("inventory_items")}
                />
              )}
              <button type="button" onClick={() => changeView("dashboard")} className={outlineButton} title="Close the list">
                <Icon icon="tabler:x" className="h-4.5 w-4.5" />
                Cancel
              </button>
            </>
          ) : (
            <>
              <PeriodSelect value={period} onChange={setPeriod} />
              <button type="button" onClick={() => changeView("list")} className={outlineButton} title="Show all items">
                <Icon icon="tabler:list-details" className="h-4.5 w-4.5 text-emerald-700" />
                Items List
              </button>
            </>
          )}

          {canCreate && (
          <Link
            href={`/${slug}/inventory/items/new`}
            className="flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:plus" className="text-base" />
            New Item
          </Link>
          )}
        </div>
      </div>

      {isList ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
          <DataTable<ItemListing>
            moduleKey="inventory_items"
            fetchApi={fetchItems}
            columnsConfigApi={columnsConfigApi}
            renderRowCell={renderRowCell}
            enableRowSelection={true}
            rowKey="id"
          />
        </div>
      ) : (
        <ItemDashboard slug={slug} period={period} onViewAll={() => changeView("list")} />
      )}
    </div>
  );
}
